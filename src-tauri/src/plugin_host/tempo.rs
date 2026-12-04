use nodaw_dsp::plan::TempoMap;
use nodaw_plugin_ipc::ring::Transport;

const SAMPLE_RATE: f64 = 48_000.0;

#[derive(Clone, Copy, Debug, PartialEq)]
struct Segment {
    frame: u64,
    bpm: f64,
    beats: f64,
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct Meter {
    frame: u64,
    beats: f64,
    bars: i32,
    numerator: u16,
    denominator: u16,
}

impl Meter {
    fn bar_beats(&self) -> f64 {
        f64::from(self.numerator) * 4.0 / f64::from(self.denominator)
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct TempoTrack {
    segments: Vec<Segment>,
    meters: Vec<Meter>,
}

impl Default for TempoTrack {
    fn default() -> Self {
        Self::constant(120.0)
    }
}

impl TempoTrack {
    pub fn constant(bpm: f64) -> Self {
        Self {
            segments: vec![Segment {
                frame: 0,
                bpm: Self::valid(bpm),
                beats: 0.0,
            }],
            meters: vec![Meter {
                frame: 0,
                beats: 0.0,
                bars: 0,
                numerator: 4,
                denominator: 4,
            }],
        }
    }

    pub fn from_map(map: &TempoMap) -> Self {
        let mut changes: Vec<(u64, f64)> = map
            .changes
            .iter()
            .filter(|change| change.frame > 0)
            .map(|change| (change.frame, Self::valid(change.bpm)))
            .collect();

        changes.sort_by_key(|(frame, _)| *frame);

        let mut track = Self::constant(map.bpm);

        for (frame, bpm) in changes {
            let (_, beats) = track.at(frame);

            track.segments.push(Segment { frame, bpm, beats });
        }

        let mut meters: Vec<(u64, u16, u16)> = map
            .meters
            .iter()
            .flatten()
            .filter(|meter| {
                (1..=64).contains(&meter.numerator)
                    && [1, 2, 4, 8, 16, 32].contains(&meter.denominator)
            })
            .map(|meter| {
                (
                    meter.frame,
                    meter.numerator as u16,
                    meter.denominator as u16,
                )
            })
            .collect();

        meters.sort_by_key(|(frame, _, _)| *frame);

        for (frame, numerator, denominator) in meters {
            let (_, beats) = track.at(frame);
            let previous = *track.meters.last().expect("a first meter");
            let bars = previous.bars
                + ((beats - previous.beats) / previous.bar_beats() - 1e-6)
                    .ceil()
                    .max(0.0) as i32;
            let meter = Meter {
                frame,
                beats,
                bars,
                numerator,
                denominator,
            };

            if frame == 0 {
                track.meters[0] = meter;
            } else {
                track.meters.push(meter);
            }
        }

        track
    }

    pub fn at(&self, frame: u64) -> (f64, f64) {
        let index = self
            .segments
            .partition_point(|segment| segment.frame <= frame)
            .saturating_sub(1);
        let segment = self.segments[index];
        let seconds = (frame - segment.frame) as f64 / SAMPLE_RATE;

        (segment.bpm, segment.beats + seconds * segment.bpm / 60.0)
    }

    pub fn transport(&self, frame: u64, playing: bool) -> Transport {
        let (tempo, beats) = self.at(frame);
        let index = self
            .meters
            .partition_point(|meter| meter.frame <= frame)
            .saturating_sub(1);
        let meter = self.meters[index];
        let into = ((beats - meter.beats) / meter.bar_beats() + 1e-9)
            .floor()
            .max(0.0);

        Transport {
            tempo,
            beats,
            bar_start: meter.beats + into * meter.bar_beats(),
            bar: meter.bars + into as i32,
            playing: u32::from(playing),
            numerator: meter.numerator,
            denominator: meter.denominator,
            reserved: 0,
        }
    }

    fn valid(bpm: f64) -> f64 {
        if bpm.is_finite() && bpm > 0.0 {
            bpm
        } else {
            120.0
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use nodaw_dsp::plan::{MeterChange, TempoChange};

    #[test]
    fn beats_follow_every_tempo_change() {
        let map = TempoMap {
            bpm: 120.0,
            changes: vec![TempoChange {
                frame: 4 * 48_000,
                bpm: 60.0,
            }],
            meters: None,
        };
        let track = TempoTrack::from_map(&map);

        assert_eq!(track.at(0), (120.0, 0.0));
        assert_eq!(track.at(2 * 48_000), (120.0, 4.0));
        assert_eq!(track.at(4 * 48_000), (60.0, 8.0));
        assert_eq!(track.at(6 * 48_000), (60.0, 10.0));
        assert_eq!(TempoTrack::constant(f64::NAN).at(48_000), (120.0, 2.0));
    }

    #[test]
    fn bars_follow_the_meter() {
        let map = TempoMap {
            bpm: 120.0,
            changes: Vec::new(),
            meters: Some(vec![
                MeterChange {
                    frame: 0,
                    numerator: 4,
                    denominator: 4,
                },
                MeterChange {
                    frame: 4 * 48_000,
                    numerator: 6,
                    denominator: 8,
                },
            ]),
        };
        let track = TempoTrack::from_map(&map);
        let at = |seconds: f64| {
            let transport = track.transport((seconds * 48_000.0) as u64, true);

            (
                transport.bar_start,
                transport.bar,
                transport.numerator,
                transport.denominator,
            )
        };

        assert_eq!(at(3.0), (4.0, 1, 4, 4));
        assert_eq!(at(4.0), (8.0, 2, 6, 8));
        assert_eq!(at(5.75), (11.0, 3, 6, 8));
        assert_eq!(TempoTrack::default().transport(0, false).playing, 0);
    }
}

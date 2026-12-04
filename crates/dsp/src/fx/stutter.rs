use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::plan::{AutomationParam, TempoMap};
use crate::traits::Effect;

pub const STUTTER: &str = "stutter";

const MAX_SLICE_SECONDS: f32 = 3.0;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub enum StutterMode {
    Gate,
    Repeat,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub enum StutterRate {
    #[serde(rename = "1/4")]
    Quarter,
    #[serde(rename = "1/8")]
    Eighth,
    #[serde(rename = "1/8T")]
    EighthTriplet,
    #[serde(rename = "1/16")]
    Sixteenth,
    #[serde(rename = "1/16T")]
    SixteenthTriplet,
    #[serde(rename = "1/32")]
    ThirtySecond,
}

impl StutterRate {
    pub fn beats(self) -> f32 {
        match self {
            StutterRate::Quarter => 1.0,
            StutterRate::Eighth => 0.5,
            StutterRate::EighthTriplet => 1.0 / 3.0,
            StutterRate::Sixteenth => 0.25,
            StutterRate::SixteenthTriplet => 1.0 / 6.0,
            StutterRate::ThirtySecond => 0.125,
        }
    }
}

fn default_bpm() -> f32 {
    120.0
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct StutterParams {
    pub mode: StutterMode,
    pub rate: StutterRate,
    pub duty: f32,
    pub depth: f32,
    pub capture_beats: f32,
    #[serde(default = "default_bpm")]
    pub bpm: f32,
}

impl Default for StutterParams {
    fn default() -> Self {
        Self {
            mode: StutterMode::Gate,
            rate: StutterRate::Sixteenth,
            duty: 0.5,
            depth: 1.0,
            capture_beats: 1.0,
            bpm: default_bpm(),
        }
    }
}

#[derive(Clone, Copy, Debug)]
struct TempoSegment {
    frame: u64,
    beat: f64,
    frames_per_beat: f64,
}

pub(crate) struct StutterEffect {
    params: StutterParams,
    segments: Vec<TempoSegment>,
    sample_rate: f32,
    position: u64,
    gain: f32,
    smoothing: f32,
    buffer: Vec<f32>,
    captured: u64,
    base_depth: f32,
}

impl StutterEffect {
    pub(crate) fn new(params: &StutterParams, sample_rate: f32) -> Result<Self, String> {
        let checks = [
            ("duty", params.duty, 0.05, 1.0),
            ("depth", params.depth, 0.0, 1.0),
            ("captureBeats", params.capture_beats, 0.25, 8.0),
            ("bpm", params.bpm, 20.0, 400.0),
        ];

        for (name, value, low, high) in checks {
            if !value.is_finite() || value < low || value > high {
                return Err(format!("stutter.{name} must be within {low}..{high}"));
            }
        }

        let buffer = match params.mode {
            StutterMode::Repeat => vec![0.0; (MAX_SLICE_SECONDS * sample_rate).ceil() as usize * 2],
            StutterMode::Gate => Vec::new(),
        };

        Ok(Self {
            params: *params,
            segments: vec![TempoSegment {
                frame: 0,
                beat: 0.0,
                frames_per_beat: 60.0 / params.bpm as f64 * sample_rate as f64,
            }],
            sample_rate,
            position: 0,
            gain: 1.0,
            smoothing: 1.0 - libm::expf(-1.0 / (0.0015 * sample_rate)),
            buffer,
            captured: 0,
            base_depth: params.depth,
        })
    }

    fn frames_per_beat(&self, bpm: f64) -> f64 {
        60.0 / bpm * self.sample_rate as f64
    }

    fn build_segments(&mut self, map: &TempoMap) {
        let start = if (20.0..=400.0).contains(&map.bpm) {
            map.bpm
        } else {
            self.params.bpm as f64
        };
        let mut segments = vec![TempoSegment {
            frame: 0,
            beat: 0.0,
            frames_per_beat: self.frames_per_beat(start),
        }];

        for change in &map.changes {
            let last = segments[segments.len() - 1];

            if !(20.0..=400.0).contains(&change.bpm) || change.frame <= last.frame {
                continue;
            }

            segments.push(TempoSegment {
                frame: change.frame,
                beat: last.beat + (change.frame - last.frame) as f64 / last.frames_per_beat,
                frames_per_beat: self.frames_per_beat(change.bpm),
            });
        }

        self.segments = segments;
    }

    fn segment_at(&self, frame: u64) -> usize {
        self.segments
            .partition_point(|segment| segment.frame <= frame)
            .saturating_sub(1)
    }

    fn beat_at(&self, frame: u64, segment: &mut usize) -> (f64, f64) {
        while *segment + 1 < self.segments.len() && frame >= self.segments[*segment + 1].frame {
            *segment += 1;
        }

        let at = self.segments[*segment];

        (
            at.beat + (frame - at.frame) as f64 / at.frames_per_beat,
            at.frames_per_beat,
        )
    }

    fn render_gate(&mut self, input: &[f32], output: &mut [f32], frames: usize) {
        let rate = self.params.rate.beats() as f64;
        let closed = 1.0 - self.params.depth;
        let mut segment = self.segment_at(self.position);

        for index in 0..frames {
            let (beat, _) = self.beat_at(self.position + index as u64, &mut segment);
            let steps = beat / rate;
            let phase = steps - libm::floor(steps);
            let target = if phase < self.params.duty as f64 {
                1.0
            } else {
                closed
            };

            self.gain += (target - self.gain) * self.smoothing;
            output[index * 2] = input[index * 2] * self.gain;
            output[index * 2 + 1] = input[index * 2 + 1] * self.gain;
        }
    }

    fn render_repeat(&mut self, input: &[f32], output: &mut [f32], frames: usize) {
        let capacity = (self.buffer.len() / 2) as u64;
        let capture = self.params.capture_beats as f64;
        let rate = self.params.rate.beats() as f64;
        let depth = self.params.depth;
        let mut segment = self.segment_at(self.position);

        for index in 0..frames {
            let (beat, frames_per_beat) = self.beat_at(self.position + index as u64, &mut segment);
            let window = (capture * frames_per_beat).max(1.0) as u64;
            let slice = ((rate * frames_per_beat) as u64).clamp(1, capacity.min(window));
            let fade = (slice / 4).clamp(1, 96);
            let windows = beat / capture;
            let offset =
                (libm::floor((windows - libm::floor(windows)) * capture * frames_per_beat + 1.0e-6)
                    as u64)
                    .min(window - 1);
            let dry_left = input[index * 2];
            let dry_right = input[index * 2 + 1];

            if offset < slice {
                let at = offset as usize * 2;

                self.buffer[at] = dry_left;
                self.buffer[at + 1] = dry_right;
                self.captured = offset + 1;
                output[index * 2] = dry_left;
                output[index * 2 + 1] = dry_right;

                continue;
            }

            let within = offset % slice;

            if within >= self.captured {
                output[index * 2] = dry_left;
                output[index * 2 + 1] = dry_right;

                continue;
            }

            let at = within as usize * 2;
            let envelope = (within.min(slice - 1 - within) as f32 / fade as f32).min(1.0);
            let wet_left = self.buffer[at] * envelope;
            let wet_right = self.buffer[at + 1] * envelope;

            output[index * 2] = dry_left + (wet_left - dry_left) * depth;
            output[index * 2 + 1] = dry_right + (wet_right - dry_right) * depth;
        }
    }
}

impl Effect for StutterEffect {
    fn render(&mut self, input: &[f32], output: &mut [f32], frames: usize, _sample_rate: f32) {
        match self.params.mode {
            StutterMode::Gate => self.render_gate(input, output, frames),
            StutterMode::Repeat => self.render_repeat(input, output, frames),
        }

        self.position += frames as u64;
    }

    fn reset(&mut self) {
        self.gain = 1.0;
        self.captured = 0;
    }

    fn seek(&mut self, frame: u64) {
        self.reset();
        self.position = frame;
    }

    fn enter(&mut self, frame: u64) {
        self.position = frame;
    }

    fn wrap(&mut self, frame: u64) {
        self.position = frame;
    }

    fn set_tempo(&mut self, bpm: f64) {
        self.set_tempo_map(&TempoMap {
            bpm,
            changes: Vec::new(),
            meters: None,
        });
    }

    fn set_tempo_map(&mut self, map: &TempoMap) {
        if (20.0..=400.0).contains(&map.bpm) {
            self.params.bpm = map.bpm as f32;
        }

        self.build_segments(map);
    }

    fn adopt(&mut self, next: &mut dyn Effect) -> bool {
        let Some(next) = next.as_any_mut().and_then(|any| any.downcast_mut::<Self>()) else {
            return false;
        };

        if next.params.mode != self.params.mode {
            return false;
        }

        self.params = next.params;
        self.base_depth = next.base_depth;
        // Swapping hands the old segments to `next`, which is dropped off the audio thread.
        std::mem::swap(&mut self.segments, &mut next.segments);

        true
    }

    fn as_any_mut(&mut self) -> Option<&mut dyn std::any::Any> {
        Some(self)
    }

    fn automation_reset(&mut self) {
        self.params.depth = self.base_depth;
    }

    fn automate(&mut self, param: AutomationParam, value: f32) {
        if matches!(param, AutomationParam::Amount | AutomationParam::Mix) {
            self.params.depth = value.clamp(0.0, 1.0);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn render(effect: &mut StutterEffect, input: &[f32], block: usize) -> Vec<f32> {
        let mut output = vec![0.0; input.len()];
        let frames = input.len() / 2;

        for start in (0..frames).step_by(block) {
            let count = block.min(frames - start);

            effect.render(
                &input[start * 2..(start + count) * 2],
                &mut output[start * 2..(start + count) * 2],
                count,
                48_000.0,
            );
        }

        output
    }

    #[test]
    fn gate_opens_on_the_step_and_closes_after_the_duty() {
        let mut effect = StutterEffect::new(&StutterParams::default(), 48_000.0).expect("valid");
        let input = vec![0.5f32; 48_000];
        let output = render(&mut effect, &input, 256);
        assert!((output[2_000 * 2] - 0.5).abs() < 1.0e-3);
        assert!(output[5_000 * 2].abs() < 1.0e-3);
        assert!((output[8_000 * 2] - 0.5).abs() < 1.0e-3);
    }

    #[test]
    fn gate_is_independent_of_block_size_and_follows_seek() {
        let input = vec![0.5f32; 24_000];
        let mut a = StutterEffect::new(&StutterParams::default(), 48_000.0).expect("valid");
        let mut b = StutterEffect::new(&StutterParams::default(), 48_000.0).expect("valid");

        assert_eq!(render(&mut a, &input, 64), render(&mut b, &input, 517));

        a.seek(3_000);

        let after = render(&mut a, &input[..400], 64);

        assert!(
            after[180 * 2] < 0.1,
            "a seek into the closed half stays closed"
        );
    }

    #[test]
    fn repeat_replays_the_first_slice() {
        let params = StutterParams {
            mode: StutterMode::Repeat,
            rate: StutterRate::Sixteenth,
            capture_beats: 1.0,
            ..StutterParams::default()
        };
        let mut effect = StutterEffect::new(&params, 48_000.0).expect("valid");
        let input: Vec<f32> = (0..24_000)
            .flat_map(|index| [index as f32 / 24_000.0, 0.0])
            .collect();
        let output = render(&mut effect, &input, 256);

        assert_eq!(output[1_000 * 2], input[1_000 * 2]);
        assert!((output[(6_000 + 3_000) * 2] - input[3_000 * 2]).abs() < 1.0e-6);
        assert!((output[(18_000 + 3_000) * 2] - input[3_000 * 2]).abs() < 1.0e-6);
    }

    #[test]
    fn gate_follows_a_tempo_change_on_the_new_grid() {
        let mut effect = StutterEffect::new(&StutterParams::default(), 48_000.0).expect("valid");

        effect.set_tempo_map(&TempoMap {
            bpm: 120.0,
            changes: vec![crate::plan::TempoChange {
                frame: 96_000,
                bpm: 60.0,
            }],
            meters: None,
        });

        let input = vec![0.5f32; 300_000];
        let output = render(&mut effect, &input, 333);
        let open = |frame: usize| output[frame * 2] > 0.45;

        assert!(
            open(96_000 + 5_000),
            "the first step after the change opens on its beat"
        );
        assert!(!open(96_000 + 8_000), "and closes after half the new step");
        assert!(
            open(96_000 + 12_000 + 1_000),
            "the next step opens 12 000 frames later"
        );
        assert!(!open(96_000 + 12_000 + 7_000));

        effect.seek(96_000 + 12_000 + 6_500);

        let after = render(&mut effect, &input[..800], 64);

        assert!(
            after[300 * 2] < 0.1,
            "a seek into the closed half stays closed"
        );
    }
}

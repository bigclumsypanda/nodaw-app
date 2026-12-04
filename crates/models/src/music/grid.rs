use super::analysis::{round3, BeatGrid};
use super::beats::BeatTimes;

const STABLE_SHARE: f64 = 0.9;
const STABLE_SPREAD: f64 = 0.04;
const DOWNBEAT_BONUS: f64 = 0.5;
const MAX_DEVIATION: f64 = 0.25;
const DEVIATION_COST: f64 = 20.0;
const MISSED_BEAT_COST: f64 = 0.1;
const MAX_BRIDGED_BEATS: usize = 16;
const NEAREST_ACROSS_BREAKS: usize = 8;
const COMPOUND_PULSE: f64 = 160.0;
const PHASE_CHANGE_RUN: usize = 3;
const FALLBACK_TEMPO: f64 = 120.0;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Bar {
    pub start: f64,
    pub end: f64,
}

pub struct Grid {
    pub grid: BeatGrid,
    pub bars: Vec<Bar>,
}

pub fn build(times: &BeatTimes, duration: f64) -> Grid {
    let beats = if times.beats.len() >= 2 {
        times.beats.clone()
    } else {
        let step = 60.0 / FALLBACK_TEMPO;

        (0..(duration / step).floor() as usize)
            .map(|index| index as f64 * step)
            .collect()
    };
    let period = median(
        &beats
            .windows(2)
            .map(|pair| pair[1] - pair[0])
            .collect::<Vec<_>>(),
    )
    .unwrap_or(60.0 / FALLBACK_TEMPO);
    let beats = filled(&regular_beats(&beats, &times.downbeats, period), period);
    let interval = median(
        &beats
            .windows(2)
            .map(|pair| pair[1] - pair[0])
            .collect::<Vec<_>>(),
    )
    .unwrap_or(period);
    let beats_per_bar = beats_per_bar(&beats, &times.downbeats);
    let starts = bar_starts(&beats, &times.downbeats, beats_per_bar as usize);
    let bar_length = interval * f64::from(beats_per_bar);
    let bars: Vec<Bar> = starts
        .iter()
        .enumerate()
        .map(|(index, &start)| Bar {
            start,
            end: starts
                .get(index + 1)
                .copied()
                .unwrap_or((start + bar_length).min(duration.max(start + interval))),
        })
        .collect();
    let pulse = 60.0 / fitted_period(&beats, interval);
    let beat_unit = if [6, 9, 12].contains(&beats_per_bar) && pulse > COMPOUND_PULSE {
        8
    } else {
        4
    };
    let quarters_per_beat = 4.0 / f64::from(beat_unit);
    let tempo = pulse * quarters_per_beat;
    let tempo_curve: Vec<f64> = bars
        .iter()
        .map(|bar| {
            round3(
                60.0 * f64::from(beats_per_bar) * quarters_per_beat
                    / (bar.end - bar.start).max(1e-3),
            )
        })
        .collect();
    let stable = tempo_curve
        .iter()
        .filter(|value| ((*value - tempo) / tempo).abs() <= STABLE_SPREAD)
        .count();

    Grid {
        grid: BeatGrid {
            beats: beats.iter().map(|value| round3(*value)).collect(),
            downbeats: times.downbeats.iter().map(|value| round3(*value)).collect(),
            beats_per_bar,
            beat_unit,
            tempo: round3(tempo),
            tempo_curve: tempo_curve.clone(),
            tempo_stable: !tempo_curve.is_empty()
                && stable as f64 >= STABLE_SHARE * tempo_curve.len() as f64,
            first_downbeat: round3(starts.first().copied().unwrap_or(0.0)),
        },
        bars,
    }
}

fn regular_beats(candidates: &[f64], downbeats: &[f64], period: f64) -> Vec<f64> {
    if candidates.len() < 3 {
        return candidates.to_vec();
    }

    let on_downbeat = |time: f64| {
        downbeats
            .iter()
            .any(|downbeat| (downbeat - time).abs() < 0.04)
    };
    let gain: Vec<f64> = candidates
        .iter()
        .map(|time| {
            1.0 + if on_downbeat(*time) {
                DOWNBEAT_BONUS
            } else {
                0.0
            }
        })
        .collect();
    let mut best: Vec<f64> = gain.clone();
    let mut previous: Vec<Option<usize>> = vec![None; candidates.len()];

    for index in 1..candidates.len() {
        for (step, earlier) in (0..index).rev().enumerate() {
            let gap = candidates[index] - candidates[earlier];

            if gap > MAX_BRIDGED_BEATS as f64 * period && step >= NEAREST_ACROSS_BREAKS {
                break;
            }

            let beats = (gap / period).round().max(1.0);
            let deviation = if beats > MAX_BRIDGED_BEATS as f64 {
                0.0
            } else {
                (gap - beats * period) / period
            };

            if deviation.abs() > MAX_DEVIATION {
                continue;
            }

            let score = best[earlier] + gain[index]
                - DEVIATION_COST * deviation * deviation
                - MISSED_BEAT_COST * (beats - 1.0);

            if score > best[index] {
                best[index] = score;
                previous[index] = Some(earlier);
            }
        }
    }

    let mut index =
        (0..candidates.len()).fold(
            0,
            |top, index| if best[index] > best[top] { index } else { top },
        );
    let mut path = vec![candidates[index]];

    while let Some(earlier) = previous[index] {
        path.push(candidates[earlier]);
        index = earlier;
    }

    path.reverse();
    path
}

fn fitted_period(beats: &[f64], fallback: f64) -> f64 {
    if beats.len() < 4 {
        return fallback;
    }

    let count = beats.len() as f64;
    let mean_index = (count - 1.0) / 2.0;
    let mean_time = beats.iter().sum::<f64>() / count;
    let (mut covariance, mut variance) = (0.0, 0.0);

    for (index, time) in beats.iter().enumerate() {
        covariance += (index as f64 - mean_index) * (time - mean_time);
        variance += (index as f64 - mean_index).powi(2);
    }

    let slope = covariance / variance;

    if (slope - fallback).abs() > 0.05 * fallback {
        fallback
    } else {
        slope
    }
}

fn filled(beats: &[f64], interval: f64) -> Vec<f64> {
    let mut out = Vec::with_capacity(beats.len());

    for (index, &beat) in beats.iter().enumerate() {
        out.push(beat);

        if let Some(&next) = beats.get(index + 1) {
            let gap = next - beat;

            if gap > 1.5 * interval {
                let count = (gap / interval).round().max(1.0) as usize;

                out.extend((1..count).map(|step| beat + gap * step as f64 / count as f64));
            }
        }
    }

    out
}

fn beats_per_bar(beats: &[f64], downbeats: &[f64]) -> u32 {
    let mut counts = [0usize; 13];

    for pair in downbeats.windows(2) {
        let inside = beats
            .iter()
            .filter(|beat| **beat >= pair[0] - 1e-6 && **beat < pair[1] - 1e-6)
            .count();

        if (2..=12).contains(&inside) {
            counts[inside] += 1;
        }
    }

    let (best, count) =
        counts.iter().enumerate().fold(
            (4, 0),
            |best, (beats, &count)| if count > best.1 { (beats, count) } else { best },
        );

    if count == 0 || best == 2 {
        4
    } else {
        best as u32
    }
}

fn bar_starts(beats: &[f64], downbeats: &[f64], per_bar: usize) -> Vec<f64> {
    let on_beat: Vec<usize> = downbeats
        .iter()
        .filter_map(|time| {
            beats
                .iter()
                .enumerate()
                .min_by(|left, right| (left.1 - time).abs().total_cmp(&(right.1 - time).abs()))
                .map(|(index, _)| index)
        })
        .collect();
    let mut votes = vec![0usize; per_bar];

    on_beat.iter().for_each(|index| votes[index % per_bar] += 1);

    let phase = votes
        .iter()
        .enumerate()
        .fold(
            (0, 0),
            |best, (phase, &count)| if count > best.1 { (phase, count) } else { best },
        )
        .0;
    let run_from = |index: usize| {
        (0..PHASE_CHANGE_RUN).all(|step| on_beat.contains(&(index + step * per_bar)))
    };
    let mut starts = Vec::new();
    let mut beat = phase;

    while beat < beats.len() {
        starts.push(beats[beat]);

        beat = on_beat
            .iter()
            .copied()
            .find(|&index| {
                index > beat
                    && index < beat + per_bar
                    && run_from(index)
                    && !on_beat.contains(&(beat + per_bar))
            })
            .unwrap_or(beat + per_bar);
    }

    starts
}

fn median(values: &[f64]) -> Option<f64> {
    if values.is_empty() {
        return None;
    }

    let mut sorted = values.to_vec();

    sorted.sort_by(f64::total_cmp);

    let middle = sorted.len() / 2;

    Some(if sorted.len().is_multiple_of(2) {
        0.5 * (sorted[middle - 1] + sorted[middle])
    } else {
        sorted[middle]
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn click_track(
        tempo: f64,
        beats: usize,
        per_bar: usize,
        skip_downbeat: Option<usize>,
    ) -> BeatTimes {
        let step = 60.0 / tempo;
        let beats: Vec<f64> = (0..beats).map(|index| 0.5 + index as f64 * step).collect();
        let downbeats = beats
            .iter()
            .enumerate()
            .filter(|(index, _)| index % per_bar == 0 && Some(index / per_bar) != skip_downbeat)
            .map(|(_, time)| *time)
            .collect();

        BeatTimes { beats, downbeats }
    }

    #[test]
    fn a_steady_click_gives_its_tempo_meter_and_bars() {
        let grid = build(&click_track(100.0, 64, 4, None), 40.0);

        assert!((grid.grid.tempo - 100.0).abs() < 0.01);
        assert_eq!(grid.grid.beats_per_bar, 4);
        assert_eq!(grid.bars.len(), 16);
        assert!(grid.grid.tempo_stable);
        assert!((grid.grid.first_downbeat - 0.5).abs() < 1e-9);
    }

    #[test]
    fn a_missed_downbeat_is_filled_and_waltz_time_is_found() {
        let grid = build(&click_track(90.0, 48, 3, Some(5)), 40.0);

        assert_eq!(grid.grid.beats_per_bar, 3);
        assert_eq!(grid.grid.beat_unit, 4);
        assert_eq!(grid.bars.len(), 16);
    }

    #[test]
    fn a_silent_break_keeps_its_beats_and_stray_downbeats_do_not_split_bars() {
        let mut times = click_track(100.0, 64, 4, None);

        times.beats.drain(20..28);
        times.downbeats.retain(|time| *time < 12.0 || *time > 17.0);
        times.downbeats.push(0.5 + 2.0 * 0.6);
        times.downbeats.sort_by(f64::total_cmp);

        let grid = build(&times, 40.0);

        assert_eq!(grid.grid.beats.len(), 64);
        assert_eq!(grid.bars.len(), 16);
        assert!(grid.grid.tempo_stable);
    }

    #[test]
    fn a_double_time_passage_keeps_its_on_beats() {
        let mut times = click_track(100.0, 64, 4, None);
        let step = 0.6;

        times
            .beats
            .extend((0..16).map(|index| 0.5 + index as f64 * step + step / 2.0));
        times.beats.sort_by(f64::total_cmp);

        let grid = build(&times, 40.0);

        assert_eq!(grid.grid.beats.len(), 64);
        assert!((grid.grid.tempo - 100.0).abs() < 0.01);
        assert_eq!(grid.bars.len(), 16);
    }

    #[test]
    fn a_jig_in_eighths_is_six_eight_at_its_quarter_tempo() {
        let grid = build(&click_track(224.0, 96, 6, None), 40.0);

        assert_eq!((grid.grid.beats_per_bar, grid.grid.beat_unit), (6, 8));
        assert!((grid.grid.tempo - 112.0).abs() < 0.01);
        assert!(grid.grid.tempo_stable);
    }

    #[test]
    fn downbeats_every_two_beats_are_half_bars_of_four_four() {
        let grid = build(&click_track(66.0, 64, 2, None), 64.0 * 60.0 / 66.0);

        assert_eq!(grid.grid.beats_per_bar, 4);
    }

    #[test]
    fn no_beats_fall_back_to_a_plain_grid() {
        let grid = build(&BeatTimes::default(), 10.0);

        assert_eq!(grid.grid.beats_per_bar, 4);
        assert!(!grid.bars.is_empty());
    }
}

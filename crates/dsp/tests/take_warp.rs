#![cfg(feature = "native-fx")]

use std::f64::consts::TAU;
use std::sync::Arc;

use assert_no_alloc::AllocDisabler;
use nodaw_dsp::clip::{ClipInstrument, CLIP};
use nodaw_dsp::plan::InstrumentPlan;
use nodaw_dsp::sampler::wav::SampleData;
use nodaw_dsp::traits::Instrument;
use nodaw_dsp::warp::{warp, Warp};

#[global_allocator]
static ALLOCATOR: AllocDisabler = AllocDisabler;

const RATE: f64 = 48_000.0;

fn never() -> bool {
    false
}

fn beats(start: f64, beat: f64, count: usize) -> Vec<f64> {
    (0..=count)
        .map(|index| start + beat * index as f64)
        .collect()
}

fn clicks(frames: usize, at: &[f64]) -> Vec<f32> {
    let mut signal = vec![0.0f32; frames];
    let mut seed = 0x2545_f491_u32;

    for &start in at {
        for offset in 0..96 {
            seed ^= seed << 13;
            seed ^= seed >> 17;
            seed ^= seed << 5;

            let noise = (seed as f32 / u32::MAX as f32) * 2.0 - 1.0;
            let index = start as usize + offset;

            if index < frames {
                signal[index] += noise * (1.0 - offset as f32 / 96.0);
            }
        }
    }

    signal
}

fn peak(signal: &[f32], near: f64, radius: usize) -> f64 {
    let from = (near as usize).saturating_sub(radius);
    let to = (near as usize + radius).min(signal.len() - 48);

    (from..to)
        .max_by(|&left, &right| {
            let energy = |at: usize| {
                signal[at..at + 48]
                    .iter()
                    .map(|sample| sample * sample)
                    .sum::<f32>()
            };

            energy(left).total_cmp(&energy(right))
        })
        .map_or(near, |at| at as f64 + 24.0)
}

fn sine(frequency: f64, frames: usize) -> Vec<f32> {
    (0..frames)
        .map(|index| (0.5 * (TAU * frequency * index as f64 / RATE).sin()) as f32)
        .collect()
}

fn frequency(signal: &[f32]) -> f64 {
    let middle = &signal[signal.len() / 4..signal.len() * 3 / 4];
    let crossings: Vec<f64> = middle
        .windows(2)
        .enumerate()
        .filter(|(_, pair)| pair[0] < 0.0 && pair[1] >= 0.0)
        .map(|(index, pair)| index as f64 + f64::from(pair[0] / (pair[0] - pair[1])))
        .collect();
    let first = crossings[0];
    let last = crossings[crossings.len() - 1];

    (crossings.len() - 1) as f64 * RATE / (last - first)
}

#[test]
fn a_click_track_at_100_bpm_lands_on_the_120_bpm_grid() {
    let source_beat = RATE * 60.0 / 100.0;
    let target_beat = RATE * 60.0 / 120.0;
    let start = RATE * 0.5;
    let source = beats(start, source_beat, 16);
    let target = beats(0.0, target_beat, 16);
    let signal = clicks((start + source_beat * 18.0) as usize, &source);
    let [left, _] = warp(
        &Warp {
            left: &signal,
            right: &signal,
            source: &source,
            target: &target,
            semitones: 0.0,
            keep_formants: false,
        },
        &never,
    )
    .expect("warp");

    for beat in 1..16 {
        let heard = peak(&signal, source[beat], 2_400) - source[beat];
        let landed = peak(&left, target[beat], 2_400) - target[beat];
        let error_ms = (landed - heard * target_beat / source_beat).abs() / RATE * 1000.0;

        assert!(
            error_ms < 2.0,
            "beat {beat} lands {error_ms:.2} ms off the grid"
        );
    }
}

#[test]
fn a_clip_at_the_sources_own_speed_ends_where_the_source_does() {
    let signal = sine(440.0, (RATE * 2.0) as usize);
    let source = [RATE * 0.5, RATE * 10.5];
    let target = [0.0, RATE * 10.0];

    for semitones in [0.0f32, 2.0] {
        let [left, right] = warp(
            &Warp {
                left: &signal,
                right: &signal,
                source: &source,
                target: &target,
                semitones,
                keep_formants: false,
            },
            &never,
        )
        .expect("warp");

        assert_eq!(left.len(), (RATE * 1.5) as usize, "{semitones:+} semitones");
        assert_eq!(right.len(), left.len());
    }

    let past = [RATE * 3.0, RATE * 4.0];
    let length = [0.0, RATE];

    assert!(warp(
        &Warp {
            left: &signal,
            right: &signal,
            source: &past,
            target: &length,
            semitones: 0.0,
            keep_formants: false,
        },
        &never,
    )
    .is_err());
}

#[test]
fn a_transposed_sine_is_in_tune() {
    let signal = sine(440.0, (RATE * 3.0) as usize);
    let source = [0.0, RATE * 2.0];
    let target = [0.0, RATE * 2.0];

    for semitones in [3.0f32, -5.0] {
        let [left, _] = warp(
            &Warp {
                left: &signal,
                right: &signal,
                source: &source,
                target: &target,
                semitones,
                keep_formants: true,
            },
            &never,
        )
        .expect("warp");
        let expected = 440.0 * 2f64.powf(f64::from(semitones) / 12.0);
        let cents = 1200.0 * (frequency(&left) / expected).log2();

        assert!(
            cents.abs() < 5.0,
            "{semitones:+} semitones is {cents:.1} cents off"
        );
    }
}

fn voice(frames: usize) -> Vec<f32> {
    (0..frames)
        .map(|index| {
            let time = index as f64 / RATE;

            (1..40)
                .map(|harmonic| {
                    let frequency = 150.0 * f64::from(harmonic);
                    let weight = (-((frequency - 800.0) / 300.0).powi(2)).exp();

                    weight * (TAU * frequency * time).sin()
                })
                .sum::<f64>() as f32
                * 0.1
        })
        .collect()
}

fn centroid(signal: &[f32]) -> f64 {
    let middle = &signal[signal.len() / 2 - 12_000..signal.len() / 2 + 12_000];
    let (mut weighted, mut total) = (0.0, 0.0);

    for bin in (10..1_000).step_by(2) {
        let frequency = bin as f64 * RATE / middle.len() as f64;
        let (mut re, mut im) = (0.0, 0.0);

        for (index, sample) in middle.iter().enumerate() {
            let phase = TAU * bin as f64 * index as f64 / middle.len() as f64;

            re += f64::from(*sample) * phase.cos();
            im += f64::from(*sample) * phase.sin();
        }

        let energy = re * re + im * im;

        weighted += frequency * energy;
        total += energy;
    }

    weighted / total
}

#[test]
fn kept_formants_stay_where_shifted_ones_move() {
    let signal = voice((RATE * 2.0) as usize);
    let source = [0.0, RATE * 1.5];
    let target = [0.0, RATE * 1.5];
    let shifted = |keep_formants| {
        let [left, _] = warp(
            &Warp {
                left: &signal,
                right: &signal,
                source: &source,
                target: &target,
                semitones: 5.0,
                keep_formants,
            },
            &never,
        )
        .expect("warp");

        centroid(&left)
    };
    let original = centroid(&signal);
    let kept = shifted(true);
    let moved = shifted(false);

    assert!(
        (kept - original).abs() < original * 0.25
            && (kept - original).abs() < (moved - original).abs(),
        "original {original:.0} Hz, kept {kept:.0} Hz, moved {moved:.0} Hz"
    );
    assert!(
        moved > original * 1.2,
        "shifted formants move up with the pitch"
    );
}

#[test]
fn the_clip_stays_continuous_where_the_ratio_changes() {
    let signal = sine(220.0, (RATE * 6.0) as usize);
    let target = beats(0.0, 24_000.0, 8);
    let source: Vec<f64> = (0..=8)
        .scan(RATE * 0.5, |at, index| {
            let current = *at;

            *at += 24_000.0 * if index % 2 == 0 { 0.9 } else { 1.1 };

            Some(current)
        })
        .collect();
    let [left, _] = warp(
        &Warp {
            left: &signal,
            right: &signal,
            source: &source,
            target: &target,
            semitones: 0.0,
            keep_formants: false,
        },
        &never,
    )
    .expect("warp");
    let slope = 0.5 * TAU * 220.0 / RATE;
    let jump = left[4_800..left.len() - 4_800]
        .windows(2)
        .map(|pair| f64::from((pair[1] - pair[0]).abs()))
        .fold(0.0, f64::max);

    assert!(
        jump < slope * 2.0,
        "a jump of {jump:.4} (a clean sine moves {slope:.4})"
    );
}

#[test]
fn the_same_input_gives_the_same_clip() {
    let signal = voice((RATE * 2.0) as usize);
    let source = [RATE * 0.2, RATE * 0.8, RATE * 1.4];
    let target = [0.0, RATE * 0.5, RATE * 1.0];
    let run = || {
        warp(
            &Warp {
                left: &signal,
                right: &signal,
                source: &source,
                target: &target,
                semitones: 2.0,
                keep_formants: true,
            },
            &never,
        )
        .expect("warp")
    };

    assert_eq!(run(), run());
    assert!(warp(
        &Warp {
            left: &signal,
            right: &signal,
            source: &source,
            target: &target,
            semitones: 2.0,
            keep_formants: true
        },
        &|| true,
    )
    .is_err());
}

#[test]
fn a_map_beyond_the_stretcher_is_refused_before_it_allocates() {
    let signal = vec![0.0f32; 48_000];
    let refused = |source: &[f64], target: &[f64]| {
        warp(
            &Warp {
                left: &signal,
                right: &signal,
                source,
                target,
                semitones: 0.0,
                keep_formants: false,
            },
            &never,
        )
        .is_err()
    };

    assert!(refused(&[0.0, 1e12], &[0.0, 48_000.0]));
    assert!(refused(&[0.0, 48_000.0], &[0.0, 1.0]));
    assert!(refused(&[0.0, 48_000.0], &[0.0, 48_000.0 * 7_200.0]));
}

#[test]
fn the_clip_instrument_renders_and_seeks_without_allocating() {
    let data = Arc::new(SampleData {
        channels: 2,
        frames: 48_000,
        data: vec![0.25; 96_000],
    });
    let plan = InstrumentPlan {
        kind: CLIP.into(),
        gain_db: -3.0,
        params: serde_json::json!({ "regions": [
            { "path": "@takes/a.wav", "atFrame": 1_000, "lengthFrames": 40_000, "offsetFrames": 0, "gainDb": -2.0, "fadeInFrames": 480, "fadeOutFrames": 480 }
        ] }),
    };
    let mut clip = ClipInstrument::load(&plan, |_| Ok(data.clone())).expect("clip");
    let mut out = vec![0.0; 512];

    assert_no_alloc::assert_no_alloc(|| {
        for _ in 0..100 {
            clip.render(&[], &mut out, 48_000.0);
        }

        clip.seek(20_000);
        clip.render(&[], &mut out, 48_000.0);
    });

    assert!(out.iter().all(|sample| *sample > 0.1));
}

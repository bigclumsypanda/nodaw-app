use std::sync::Arc;

use assert_no_alloc::AllocDisabler;
use nodaw_dsp::dsp::convolution::{Convolver, Impulse};
use nodaw_dsp::fx::{CabLibrary, CabParams, StarterEffectFactory, CAB};
use nodaw_dsp::plan::InsertPlan;
use nodaw_dsp::traits::{Effect, EffectFactory};

#[global_allocator]
static ALLOCATOR: AllocDisabler = AllocDisabler;

const RATE: f32 = 48_000.0;

fn noise(frames: usize, seed: u32) -> Vec<f32> {
    let mut state = seed.max(1);

    (0..frames)
        .map(|_| {
            state ^= state << 13;
            state ^= state >> 17;
            state ^= state << 5;
            state as f32 / u32::MAX as f32 * 2.0 - 1.0
        })
        .collect()
}

fn direct(input: &[f32], taps: &[f32]) -> Vec<f64> {
    (0..input.len())
        .map(|frame| {
            taps.iter()
                .enumerate()
                .take(frame + 1)
                .map(|(tap, &weight)| weight as f64 * input[frame - tap] as f64)
                .sum()
        })
        .collect()
}

fn convolve(impulse: &Arc<Impulse>, input: &[f32], blocks: &[usize]) -> Vec<f32> {
    let mut convolver = Convolver::new(impulse.clone());
    let mut output = vec![0.0; input.len()];
    let mut start = 0;

    for size in blocks.iter().cycle() {
        if start >= input.len() {
            break;
        }

        let n = (*size).min(input.len() - start);
        convolver.process(&input[start..start + n], &mut output[start..start + n]);
        start += n;
    }

    output
}

#[test]
fn partitioned_convolution_equals_direct_convolution() {
    let input = noise(6_000, 7);

    for length in [1usize, 50, 127, 128, 129, 300, 1_024, 4_097] {
        let taps: Vec<f32> = noise(length, length as u32 + 3)
            .iter()
            .enumerate()
            .map(|(index, value)| value * libm::expf(-(index as f32) / 400.0))
            .collect();
        let impulse = Impulse::new(&taps).expect("impulse");
        let expected = direct(&input, &taps);
        let whole = convolve(&impulse, &input, &[6_000]);
        let worst = whole
            .iter()
            .zip(&expected)
            .map(|(actual, expected)| (*actual as f64 - expected).abs())
            .fold(0.0, f64::max);
        let scale = expected
            .iter()
            .fold(0.0f64, |peak, value| peak.max(value.abs()));
        assert!(
            worst < 1.0e-5 * scale,
            "{length} taps: worst error {worst:e} of {scale:e}"
        );

        for blocks in [&[1usize][..], &[7, 128, 1, 300], &[64]] {
            assert_eq!(
                convolve(&impulse, &input, blocks),
                whole,
                "{length} taps, blocks {blocks:?}"
            );
        }
    }
}

#[test]
fn the_convolver_has_no_latency() {
    let taps: Vec<f32> = (0..2_000)
        .map(|index| if index == 0 { 0.5 } else { 0.0 })
        .collect();
    let impulse = Impulse::new(&taps).expect("impulse");
    let mut input = vec![0.0; 1_000];
    input[0] = 1.0;
    let output = convolve(&impulse, &input, &[64]);
    assert!((output[0] - 0.5).abs() < 1.0e-6);
    assert!(output[1..].iter().all(|value| value.abs() < 1.0e-6));
}

fn wav(channels: u16, rate: u32, samples: &[f32]) -> Vec<u8> {
    let spec = hound::WavSpec {
        channels,
        sample_rate: rate,
        bits_per_sample: 32,
        sample_format: hound::SampleFormat::Float,
    };
    let mut cursor = std::io::Cursor::new(Vec::new());
    let mut writer = hound::WavWriter::new(&mut cursor, spec).expect("wav");

    for &sample in samples {
        writer.write_sample(sample).expect("sample");
    }

    writer.finalize().expect("wav");
    cursor.into_inner()
}

fn cabinet(frames: usize, rate: f32) -> Vec<f32> {
    (0..frames)
        .map(|index| {
            let time = index as f32 - 200.0;

            if time < 0.0 {
                0.0
            } else {
                0.8 * libm::sinf(2.0 * core::f32::consts::PI * 2_500.0 * time / rate)
                    * libm::expf(-time / (0.004 * rate))
            }
        })
        .collect()
}

fn cab(path: &str, stereo: bool) -> Box<dyn Effect> {
    let params = CabParams {
        path: path.into(),
        gain_db: 0.0,
        low_cut_hz: 10.0,
        high_cut_hz: 22_000.0,
        stereo,
        mix: 1.0,
    };
    let plan = InsertPlan {
        kind: CAB.into(),
        params: serde_json::to_value(params).expect("params"),
    };

    StarterEffectFactory.create(&plan, RATE).expect("cab")
}

fn render(effect: &mut dyn Effect, input: &[f32]) -> Vec<f32> {
    let mut output = vec![0.0; input.len()];
    effect.render(input, &mut output, input.len() / 2, RATE);
    output
}

#[test]
fn registered_irs_are_trimmed_resampled_and_normalised() {
    let info = CabLibrary::register(
        "@test/cab-441",
        &wav(1, 44_100, &cabinet(4_410, 44_100.0)),
        true,
    )
    .expect("ir");
    assert_eq!(info.channels, 1);
    assert!(!info.truncated);
    assert!(
        (info.length_ms - (100.0 - 200.0 / 44.1)).abs() < 1.0,
        "silence trimmed: {} ms",
        info.length_ms
    );

    CabLibrary::register(
        "@test/cab-48",
        &wav(1, 48_000, &cabinet(4_800, 48_000.0)),
        true,
    )
    .expect("ir");
    let mut impulse = vec![0.0f32; 2 * 4_800];
    impulse[0] = 1.0;
    impulse[1] = 1.0;
    let response = render(cab("@test/cab-48", false).as_mut(), &impulse);
    let first = response
        .iter()
        .step_by(2)
        .position(|value| value.abs() > 1.0e-6)
        .expect("response");
    assert_eq!(first, 8, "the cabinet starts after the pre-roll");

    let input: Vec<f32> = noise(96_000, 11)
        .into_iter()
        .flat_map(|value| [0.25 * value, 0.25 * value])
        .collect();
    let output = render(cab("@test/cab-441", false).as_mut(), &input);
    let rms = |samples: &[f32]| {
        (samples.iter().map(|value| value * value).sum::<f32>() / samples.len() as f32).sqrt()
    };
    let change = 20.0 * (rms(&output[9_600..]) / rms(&input[9_600..])).log10();
    assert!(change.abs() < 1.0, "level change {change} dB");
}

#[test]
fn long_irs_are_cut_and_unusable_files_refused() {
    let info = CabLibrary::register("@test/cab-long", &wav(1, 48_000, &noise(48_000, 5)), true)
        .expect("ir");
    assert!(info.truncated);
    assert!((info.length_ms - 16_384.0 / 48.0).abs() < 0.1);

    assert!(CabLibrary::register("@test/cab-silent", &wav(1, 48_000, &[0.0; 100]), true).is_err());

    let mut stray = wav(1, 48_000, &cabinet(4_800, 48_000.0));
    let data = stray
        .windows(4)
        .position(|id| id == b"data")
        .expect("data chunk");
    let size = u32::from_le_bytes(stray[data + 4..data + 8].try_into().expect("size")) + 1;
    stray[data + 4..data + 8].copy_from_slice(&size.to_le_bytes());
    stray.push(0);
    let riff = stray.len() as u32 - 8;
    stray[4..8].copy_from_slice(&riff.to_le_bytes());
    assert!(CabLibrary::register("@test/cab-stray-byte", &stray, true).is_ok());
    assert!(CabLibrary::register("@test/cab-text", b"not a wav", true).is_err());
    assert!(!CabLibrary::is_registered("@test/cab-text"));

    let plan = InsertPlan {
        kind: CAB.into(),
        params: serde_json::json!({ "path": "@test/cab-none", "gainDb": 0.0, "lowCutHz": 80.0, "highCutHz": 8000.0, "stereo": false, "mix": 1.0 }),
    };
    assert!(StarterEffectFactory.create(&plan, RATE).is_err());
}

#[test]
fn a_stereo_ir_keeps_its_channels_apart() {
    let left = cabinet(2_000, 48_000.0);
    let right: Vec<f32> = left.iter().map(|value| -0.5 * value).collect();
    let interleaved: Vec<f32> = left
        .iter()
        .zip(&right)
        .flat_map(|(left, right)| [*left, *right])
        .collect();
    CabLibrary::register("@test/cab-stereo", &wav(2, 48_000, &interleaved), true).expect("ir");
    let mut impulse = vec![0.0f32; 2 * 4_800];
    impulse[0] = 1.0;
    impulse[1] = 1.0;
    let response = render(cab("@test/cab-stereo", false).as_mut(), &impulse);
    let peak = |channel: usize| {
        response
            .iter()
            .skip(channel)
            .step_by(2)
            .fold(0.0f32, |peak, value| peak.max(value.abs()))
    };
    assert!(
        (peak(1) / peak(0) - 0.5).abs() < 0.02,
        "right is half the left ({})",
        peak(1) / peak(0)
    );
}

#[test]
fn rendering_is_split_invariant_and_allocation_free() {
    CabLibrary::register(
        "@test/cab-split",
        &wav(1, 48_000, &cabinet(9_000, 48_000.0)),
        true,
    )
    .expect("ir");
    let input: Vec<f32> = noise(20_000, 3)
        .into_iter()
        .flat_map(|value| [value, -value])
        .collect();

    for stereo in [false, true] {
        let mut effect = cab("@test/cab-split", stereo);
        let whole = render(effect.as_mut(), &input);
        effect.reset();
        let mut split = vec![0.0; input.len()];

        assert_no_alloc::assert_no_alloc(|| {
            let mut start = 0;

            for size in [1usize, 300, 37, 1_024, 5].iter().cycle() {
                if start >= 20_000 {
                    break;
                }

                let n = (*size).min(20_000 - start);
                effect.render(
                    &input[2 * start..2 * (start + n)],
                    &mut split[2 * start..2 * (start + n)],
                    n,
                    RATE,
                );
                start += n;
            }

            effect.reset();
        });

        assert_eq!(split, whole, "stereo {stereo}");
    }
}

#[test]
fn trimming_can_be_kept_off_and_other_rates_register() {
    let ir = cabinet(4_800, 48_000.0);
    let kept =
        CabLibrary::register("@test/cab-untrimmed", &wav(1, 48_000, &ir), false).expect("ir");
    assert!(
        (kept.length_ms - 100.0).abs() < 0.01,
        "leading silence kept: {} ms",
        kept.length_ms
    );

    let high = CabLibrary::register(
        "@test/cab-96",
        &wav(1, 96_000, &cabinet(9_600, 96_000.0)),
        false,
    )
    .expect("ir");
    assert!(
        (high.length_ms - 100.0).abs() < 1.0,
        "96 kHz: {} ms",
        high.length_ms
    );
}

#[test]
fn hostile_files_are_refused() {
    let mut header = wav(1, 48_000, &[0.5; 64]);
    header[24..28].copy_from_slice(&100u32.to_le_bytes());
    assert!(CabLibrary::register("@test/cab-100hz", &header, true).is_err());

    let mut nan = cabinet(1_000, 48_000.0);
    nan[500] = f32::NAN;
    assert!(CabLibrary::register("@test/cab-nan", &wav(1, 48_000, &nan), true).is_err());
    assert!(CabLibrary::register("@test/cab-tiny", &wav(1, 48_000, &[1.0e-9; 200]), true).is_err());
    assert!(CabLibrary::register("@test/cab-quad", &wav(4, 48_000, &[0.5; 400]), true).is_err());
}

#[test]
fn gain_mix_and_cuts_shape_the_output() {
    CabLibrary::register("@test/cab-unit", &wav(1, 48_000, &[1.0]), true).expect("ir");
    let plan = |gain_db: f32, low_cut_hz: f32, mix: f32| InsertPlan {
        kind: CAB.into(),
        params: serde_json::to_value(CabParams {
            path: "@test/cab-unit".into(),
            gain_db,
            low_cut_hz,
            high_cut_hz: 22_000.0,
            stereo: true,
            mix,
        })
        .expect("params"),
    };
    let tone = |frequency: f32| -> Vec<f32> {
        (0..48_000)
            .flat_map(|frame| {
                let value =
                    0.3 * libm::sinf(2.0 * core::f32::consts::PI * frequency * frame as f32 / RATE);
                [value, value]
            })
            .collect()
    };
    let rms = |samples: &[f32]| {
        (samples[9_600..]
            .iter()
            .map(|value| value * value)
            .sum::<f32>()
            / (samples.len() - 9_600) as f32)
            .sqrt()
    };
    let level = |gain_db: f32, low_cut_hz: f32, mix: f32, input: &[f32]| {
        let mut effect = StarterEffectFactory
            .create(&plan(gain_db, low_cut_hz, mix), RATE)
            .expect("cab");
        20.0 * (rms(&render(effect.as_mut(), input)) / rms(input)).log10()
    };
    let kilohertz = tone(1_000.0);

    assert!(
        level(0.0, 10.0, 1.0, &kilohertz).abs() < 0.1,
        "a unit IR passes 1 kHz"
    );
    assert!(
        (level(-6.0, 10.0, 1.0, &kilohertz) + 6.0).abs() < 0.1,
        "gain"
    );
    assert!(
        level(0.0, 500.0, 1.0, &tone(100.0)) < -20.0,
        "the low cut removes 100 Hz"
    );

    let mut dry = StarterEffectFactory
        .create(&plan(-12.0, 500.0, 0.0), RATE)
        .expect("cab");
    assert_eq!(
        render(dry.as_mut(), &kilohertz),
        kilohertz,
        "mix 0 is the dry signal"
    );
}

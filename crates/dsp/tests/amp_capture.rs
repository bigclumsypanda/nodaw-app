use assert_no_alloc::AllocDisabler;
use nodaw_dsp::amp::{AmpLibrary, AmpParams, AMP};
use nodaw_dsp::fx::StarterEffectFactory;
use nodaw_dsp::plan::InsertPlan;
use nodaw_dsp::traits::{Effect, EffectFactory};
use serde_json::json;

#[global_allocator]
static ALLOCATOR: AllocDisabler = AllocDisabler;

const RATE: f32 = 48_000.0;

fn identity(path: &str, sample_rate: f64, metadata: serde_json::Value) {
    let document = json!({
        "version": "0.7.0",
        "architecture": "Linear",
        "config": { "receptive_field": 1, "bias": false, "in_channels": 1, "out_channels": 1 },
        "weights": [1.0],
        "sample_rate": sample_rate,
        "metadata": metadata,
    });
    AmpLibrary::register(path, &serde_json::to_vec(&document).expect("json")).expect("capture");
}

fn amp(path: &str, input_db: f32, calibrate: bool) -> Box<dyn Effect> {
    let params = AmpParams {
        path: path.into(),
        input_db,
        output_db: 0.0,
        calibrate,
        size: 1.0,
        mix: 1.0,
        normalise: false,
    };
    let plan = InsertPlan {
        kind: AMP.into(),
        params: serde_json::to_value(params).expect("params"),
    };

    StarterEffectFactory.create(&plan, RATE).expect("amp")
}

fn sine(frames: usize) -> Vec<f32> {
    (0..frames)
        .flat_map(|frame| {
            let value =
                0.25 * libm::sinf(2.0 * core::f32::consts::PI * 1_000.0 * frame as f32 / RATE);
            [value, value]
        })
        .collect()
}

fn render(effect: &mut dyn Effect, input: &[f32]) -> Vec<f32> {
    let mut output = vec![0.0; input.len()];
    effect.render(input, &mut output, input.len() / 2, RATE);
    output
}

fn rms(samples: &[f32]) -> f32 {
    (samples.iter().map(|value| value * value).sum::<f32>() / samples.len() as f32).sqrt()
}

fn ratio_db(output: &[f32], input: &[f32]) -> f32 {
    20.0 * (rms(&output[4_800..]) / rms(&input[4_800..])).log10()
}

#[test]
fn levels_follow_the_plugin() {
    identity("@test/amp-plain", 48_000.0, json!({}));
    identity(
        "@test/amp-loud",
        48_000.0,
        json!({ "loudness": -24.0, "input_level_dbu": 18.0 }),
    );
    let input = sine(24_000);

    let plain = render(amp("@test/amp-plain", 0.0, true).as_mut(), &input);
    assert!(
        ratio_db(&plain, &input).abs() < 0.05,
        "a capture without levels is unity"
    );

    let driven = render(amp("@test/amp-plain", 6.0, true).as_mut(), &input);
    assert!((ratio_db(&driven, &input) - 6.0).abs() < 0.05, "input gain");

    let calibrated = render(amp("@test/amp-loud", 0.0, true).as_mut(), &input);
    assert!(ratio_db(&calibrated, &input).abs() < 0.05, "calibrated");

    let uncalibrated = render(amp("@test/amp-loud", 0.0, false).as_mut(), &input);
    assert!(
        (ratio_db(&uncalibrated, &input) - 6.0).abs() < 0.05,
        "normalized only"
    );
}

#[test]
fn stereo_input_is_averaged_and_dc_is_blocked() {
    identity("@test/amp-dc", 48_000.0, json!({}));
    let mut effect = amp("@test/amp-dc", 0.0, false);
    let input: Vec<f32> = (0..96_000).flat_map(|_| [0.5f32, 0.1]).collect();
    let output = render(effect.as_mut(), &input);
    assert!(
        (output[0] - 0.3).abs() < 1.0e-3,
        "the first frame is the average"
    );
    assert!(
        output[output.len() - 1].abs() < 1.0e-3,
        "a constant input decays to zero"
    );
}

#[test]
fn a_capture_at_another_rate_plays_through_the_bridge() {
    identity("@test/amp-441", 44_100.0, json!({}));
    let mut effect = amp("@test/amp-441", 0.0, false);
    let latency = effect.latency_frames() as usize;
    assert!((8..=64).contains(&latency), "latency {latency}");

    let input = sine(24_000);
    let output = render(effect.as_mut(), &input);
    assert!(
        ratio_db(&output, &input).abs() < 0.2,
        "level {}",
        ratio_db(&output, &input)
    );

    let aligned: f32 = (6_000..20_000)
        .map(|frame| (output[2 * (frame + latency)] - input[2 * frame]).abs())
        .fold(0.0, f32::max);
    assert!(
        aligned < 0.02,
        "the reported latency aligns the signal ({aligned})"
    );

    effect.reset();
    let mut split = vec![0.0; input.len()];
    let mut start = 0;

    for size in [1usize, 37, 512, 5, 128].iter().cycle() {
        if start >= 24_000 {
            break;
        }

        let n = (*size).min(24_000 - start);
        effect.render(
            &input[2 * start..2 * (start + n)],
            &mut split[2 * start..2 * (start + n)],
            n,
            RATE,
        );
        start += n;
    }

    assert_eq!(split, output);
}

#[test]
fn unknown_and_broken_captures_are_plan_errors() {
    let plan = |path: &str| InsertPlan {
        kind: AMP.into(),
        params: json!({ "path": path, "inputDb": 0.0, "outputDb": 0.0, "calibrate": true, "size": 1.0, "mix": 1.0 }),
    };

    assert!(StarterEffectFactory
        .create(&plan("@test/none"), RATE)
        .is_err());
    assert!(AmpLibrary::register("@test/broken", br#"{"version":"0.7.0"}"#).is_err());
    assert!(!AmpLibrary::is_registered("@test/broken"));
}

#[test]
fn rendering_and_reset_do_not_allocate() {
    let path = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/tests/fixtures/nam/gen-wavenet-a2-lite.nam"
    );
    AmpLibrary::register("@test/amp-a2", &std::fs::read(path).expect("fixture")).expect("capture");
    identity("@test/amp-noalloc-441", 44_100.0, json!({}));
    let input = sine(4_096);

    for path in ["@test/amp-a2", "@test/amp-noalloc-441"] {
        let mut effect = amp(path, 3.0, true);
        let mut output = vec![0.0; input.len()];

        assert_no_alloc::assert_no_alloc(|| {
            effect.render(&input, &mut output, 4_096, RATE);
            effect.reset();
            effect.render(&input[..2_000], &mut output[..2_000], 1_000, RATE);
        });

        assert!(output.iter().all(|value| value.is_finite()));
    }
}

fn amp_with(path: &str, output_db: f32, mix: f32) -> Box<dyn Effect> {
    let plan = InsertPlan {
        kind: AMP.into(),
        params: serde_json::to_value(AmpParams {
            path: path.into(),
            input_db: 0.0,
            output_db,
            calibrate: false,
            size: 1.0,
            mix,
            normalise: false,
        })
        .expect("params"),
    };

    StarterEffectFactory.create(&plan, RATE).expect("amp")
}

#[test]
fn output_gain_and_the_delayed_dry_signal_line_up() {
    identity("@test/amp-mix-441", 44_100.0, json!({}));
    let mut effect = amp_with("@test/amp-mix-441", -6.0, 0.5);
    let latency = effect.latency_frames() as usize;
    let input = sine(24_000);
    let output = render(effect.as_mut(), &input);
    let expected = 0.5 * 10f32.powf(-6.0 / 20.0) + 0.5;
    let worst = (6_000..20_000)
        .map(|frame| (output[2 * (frame + latency)] - expected * input[2 * frame]).abs())
        .fold(0.0, f32::max);
    assert!(worst < 0.01, "wet and dry stay aligned ({worst})");
}

#[test]
fn a_stereo_capture_keeps_its_sides() {
    let document = json!({
        "version": "0.7.0",
        "architecture": "ConvNet",
        "config": { "channels": 2, "dilations": [1], "batchnorm": false, "activation": "Hardtanh", "in_channels": 2, "out_channels": 2 },
        "weights": [0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0],
        "sample_rate": 48_000,
    });
    let info = AmpLibrary::register(
        "@test/amp-stereo",
        &serde_json::to_vec(&document).expect("json"),
    )
    .expect("capture");
    assert_eq!((info.inputs, info.outputs), (2, 2));
    let input: Vec<f32> = sine(24_000)
        .chunks_exact(2)
        .flat_map(|frame| [frame[0], 0.0])
        .collect();
    let output = render(amp_with("@test/amp-stereo", 0.0, 1.0).as_mut(), &input);
    let left: Vec<f32> = output.iter().step_by(2).copied().collect();
    let right: Vec<f32> = output.iter().skip(1).step_by(2).copied().collect();
    assert!(rms(&left[4_800..]) > 0.15);
    assert!(rms(&right[4_800..]) < 1.0e-6);
}

#[test]
fn hostile_captures_are_refused_or_bounded() {
    let capture = |sample_rate: serde_json::Value, metadata: serde_json::Value| {
        serde_json::to_vec(&json!({
            "version": "0.7.0",
            "architecture": "LSTM",
            "config": { "num_layers": 1, "input_size": 1, "hidden_size": 3 },
            "weights": vec![0.1f32; 70],
            "sample_rate": sample_rate,
            "metadata": metadata,
        }))
        .expect("json")
    };

    let started = std::time::Instant::now();
    assert!(
        AmpLibrary::register("@test/amp-rate-huge", &capture(json!(1.0e300), json!({}))).is_err()
    );
    assert!(
        AmpLibrary::register("@test/amp-rate-odd", &capture(json!(44_101), json!({}))).is_err()
    );
    assert!(
        started.elapsed().as_secs_f32() < 1.0,
        "refused before any prewarm"
    );

    identity(
        "@test/amp-loudness",
        48_000.0,
        json!({ "loudness": -400.0, "input_level_dbu": 400.0 }),
    );
    let input: Vec<f32> = sine(24_000).iter().map(|value| value * 0.001).collect();
    let normalised = render(amp("@test/amp-loudness", 0.0, false).as_mut(), &input);
    assert!(
        (ratio_db(&normalised, &input) - 30.0).abs() < 0.1,
        "normalization is capped at +30 dB"
    );
    let calibrated = render(amp("@test/amp-loudness", 0.0, true).as_mut(), &input);
    assert!(
        ratio_db(&calibrated, &input).abs() < 0.1,
        "calibration is capped at −30 dB"
    );

    let heavy = serde_json::to_vec(&json!({
        "version": "0.7.0",
        "architecture": "LSTM",
        "config": { "num_layers": 1, "input_size": 1, "hidden_size": 260 },
        "weights": vec![0.0f32; 4 * 260 * 261 + 4 * 260 + 2 * 260 + 260 + 1],
        "sample_rate": 48_000,
    }))
    .expect("json");
    let error = AmpLibrary::register("@test/amp-heavy", &heavy).expect_err("refused");
    assert!(error.contains("too heavy"), "{error}");
}

#[test]
fn a_capture_resting_away_from_zero_starts_without_a_step() {
    let document = json!({
        "version": "0.7.0",
        "architecture": "Linear",
        "config": { "receptive_field": 1, "bias": true },
        "weights": [1.0, 0.3],
        "sample_rate": 48_000,
    });
    AmpLibrary::register(
        "@test/amp-offset",
        &serde_json::to_vec(&document).expect("json"),
    )
    .expect("capture");
    let mut effect = amp_with("@test/amp-offset", 0.0, 1.0);
    let silence = vec![0.0f32; 2 * 4_800];

    for _ in 0..2 {
        let output = render(effect.as_mut(), &silence);
        assert!(
            output.iter().all(|value| value.abs() < 1.0e-6),
            "no step from the resting offset"
        );
        effect.reset();
    }
}

#[test]
fn captures_without_loudness_metadata_are_normalised_by_a_measurement() {
    let quiet = |path: &str, weight: f32| {
        let document = json!({
            "version": "0.7.0",
            "architecture": "Linear",
            "config": { "receptive_field": 1, "bias": false, "in_channels": 1, "out_channels": 1 },
            "weights": [weight],
            "sample_rate": 48_000.0,
        });
        AmpLibrary::register(path, &serde_json::to_vec(&document).expect("json")).expect("capture");
    };
    let normalised = |path: &str, normalise: bool| {
        let params = AmpParams {
            path: path.into(),
            input_db: 0.0,
            output_db: 0.0,
            calibrate: true,
            size: 1.0,
            mix: 1.0,
            normalise,
        };
        let plan = InsertPlan {
            kind: AMP.into(),
            params: serde_json::to_value(params).expect("params"),
        };

        StarterEffectFactory.create(&plan, RATE).expect("amp")
    };

    quiet("@test/amp-hot", 1.0);
    quiet("@test/amp-soft", 0.1);

    let input = sine(24_000);
    let hot = render(normalised("@test/amp-hot", true).as_mut(), &input);
    let soft = render(normalised("@test/amp-soft", true).as_mut(), &input);

    assert!(
        (ratio_db(&hot, &input) - ratio_db(&soft, &input)).abs() < 0.1,
        "normalized captures play at one level"
    );

    let raw_hot = render(normalised("@test/amp-hot", false).as_mut(), &input);
    let raw_soft = render(normalised("@test/amp-soft", false).as_mut(), &input);

    assert!(
        (ratio_db(&raw_hot, &input) - ratio_db(&raw_soft, &input) - 20.0).abs() < 0.1,
        "without normalize the capture's own level stays"
    );
}

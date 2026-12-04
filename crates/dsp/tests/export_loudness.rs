use nodaw_dsp::analysis::loudness;
use nodaw_dsp::analysis::true_peak_16x;
use nodaw_dsp::export::{
    encode_wav_16, master_loudness_gain, render_loop, render_loop_calibrated_with_factories,
    set_master_loudness_gain, LoopExportOptions, LoudnessCalibration,
};
use nodaw_dsp::plan::RenderPlan;
use nodaw_dsp::traits::EngineFactories;

const RATE: f32 = 48_000.0;
const STREAMING_TARGET_LUFS: f32 = -14.0;

#[derive(serde::Deserialize)]
struct ExampleFixture {
    plan: RenderPlan,
    #[serde(rename = "loop")]
    loop_range: LoopRange,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct LoopRange {
    from_frame: u64,
    period_frames: u64,
}

fn example() -> ExampleFixture {
    let mut fixture: ExampleFixture = serde_json::from_str(include_str!(
        "../../../tests/Application/Audio/Config/example-plan.fixture.json"
    ))
    .expect("example plan fixture parses");

    fixture.loop_range.period_frames /= 2;
    fixture
}

fn options() -> LoopExportOptions {
    LoopExportOptions {
        warmup_periods: 1,
        max_periods: 2,
    }
}

fn decoded_samples(wav: &[u8]) -> Vec<f32> {
    let data = wav
        .windows(4)
        .position(|window| window == b"data")
        .expect("data chunk")
        + 8;

    wav[data..]
        .chunks_exact(2)
        .map(|pair| i16::from_le_bytes([pair[0], pair[1]]) as f32 / 32_767.0)
        .collect()
}

fn integrated_lufs(samples: &[f32]) -> f32 {
    loudness::measure(samples, RATE)
        .integrated_lufs
        .unwrap_or(f32::NAN)
}

fn true_peak_db(samples: &[f32]) -> f32 {
    loudness::linear_to_db(loudness::measure(samples, RATE).true_peak).unwrap_or(f32::NAN)
}

fn quiet_example() -> (RenderPlan, LoopRange) {
    let fixture = example();
    let mut plan = fixture.plan;
    let gain = master_loudness_gain(&plan).expect("the default chain carries a loudness gain");

    set_master_loudness_gain(&mut plan, gain - 6.0);

    (plan, fixture.loop_range)
}

fn calibrate(
    plan: &RenderPlan,
    range: &LoopRange,
    target: Option<f32>,
) -> (Vec<f32>, LoudnessCalibration) {
    let (exported, calibration) = render_loop_calibrated_with_factories(
        plan,
        range.from_frame,
        range.period_frames,
        options(),
        target,
        EngineFactories::default(),
    )
    .expect("calibrated loop renders");

    (exported.samples, calibration)
}

#[test]
fn export_calibration_closes_the_material_spread() {
    let (plan, range) = quiet_example();

    let ((samples, calibration), plain) = std::thread::scope(|scope| {
        let plain = scope.spawn(|| {
            render_loop(&plan, range.from_frame, range.period_frames, options())
                .expect("plain loop renders")
        });

        (
            calibrate(&plan, &range, Some(STREAMING_TARGET_LUFS)),
            plain.join().expect("plain render"),
        )
    });
    let plain_lufs = integrated_lufs(&plain.samples);

    assert!(
        (plain_lufs - STREAMING_TARGET_LUFS).abs() > 3.0,
        "the quiet fixture is not quiet: {plain_lufs:.2} LUFS"
    );

    let calibrated_lufs = integrated_lufs(&samples);
    let correction = calibration.correction_db().unwrap_or(f32::NAN);

    println!(
        "[nodaw] export calibration: {plain_lufs:.2} LUFS plain, gain {:.2} -> {:.2} dB, {calibrated_lufs:.2} LUFS after",
        calibration.before_gain_db.unwrap_or(f32::NAN),
        calibration.after_gain_db.unwrap_or(f32::NAN),
    );

    assert!(calibration.recalibrated, "the quiet plan was not corrected");
    assert_eq!(calibration.target_lufs, Some(STREAMING_TARGET_LUFS));
    assert!(
        correction > 5.0,
        "correction {correction:.2} dB does not recover the 6 dB miss"
    );
    assert!(
        (calibrated_lufs - STREAMING_TARGET_LUFS).abs() <= 0.5,
        "calibrated loop {calibrated_lufs:.2} LUFS misses the target"
    );
}

#[test]
fn export_calibration_is_optional_and_bounded() {
    let (plan, range) = quiet_example();

    let mut at_bound = plan.clone();

    for track in &mut at_bound.tracks {
        track.gain_db -= 30.0;
    }

    set_master_loudness_gain(&mut at_bound, 24.0);

    let ((_, untouched), (samples, bounded)) = std::thread::scope(|scope| {
        let untouched = scope.spawn(|| calibrate(&plan, &range, None));

        (
            untouched.join().expect("untouched render"),
            calibrate(&at_bound, &range, Some(STREAMING_TARGET_LUFS)),
        )
    });

    assert!(!untouched.recalibrated, "no target must not re-render");
    assert_eq!(untouched.target_lufs, None);
    assert_eq!(untouched.after_gain_db, untouched.before_gain_db);
    assert_eq!(bounded.after_gain_db, Some(24.0));
    assert!(
        !bounded.recalibrated,
        "a clamped correction must not re-render"
    );
    assert!(
        integrated_lufs(&samples) < STREAMING_TARGET_LUFS,
        "the material got quieter than its +24 dB stage allows"
    );
}

#[test]
fn decoded_export_holds_its_ceiling_under_an_independent_estimator() {
    let fixture = example();
    let (samples, calibration) = calibrate(
        &fixture.plan,
        &fixture.loop_range,
        Some(STREAMING_TARGET_LUFS),
    );
    let wav = encode_wav_16(
        &samples,
        48_000,
        Some(fixture.loop_range.period_frames as u32),
    );
    let decoded = decoded_samples(&wav);
    let engine_db = true_peak_db(&decoded);
    let reference_db = 20.0 * true_peak_16x(&decoded, 2).max(1.0e-12).log10();

    println!(
        "[nodaw] decoded export true peak: engine {engine_db:.3} dBTP, 16x reference {reference_db:.3} dBTP (gain {:?} -> {:?})",
        calibration.before_gain_db, calibration.after_gain_db,
    );

    assert!(
        reference_db <= -1.0,
        "the decoded file reads {reference_db:.3} dBTP in the independent estimator"
    );
    assert!(
        engine_db <= -1.0,
        "the decoded file reads {engine_db:.3} dBTP in the engine meter"
    );
    assert!(
        engine_db >= reference_db - 0.25,
        "the engine meter under-reads the independent estimator: {engine_db:.3} vs {reference_db:.3} dBTP"
    );
    assert!(decoded.iter().all(|sample| sample.is_finite()));
    assert_eq!(
        loudness::measure(&decoded, RATE).non_finite,
        0,
        "the decoded file carries non-finite samples"
    );
}

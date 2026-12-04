use nodaw_dsp::analysis::{loudness, render_range};
use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::export::{render_loop, LoopExportOptions};
use nodaw_dsp::fx;
use nodaw_dsp::plan::*;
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
    serde_json::from_str(include_str!(
        "../../../tests/Application/Audio/Config/example-plan.fixture.json"
    ))
    .expect("example plan fixture parses")
}

fn params<T: serde::Serialize>(value: &T) -> serde_json::Value {
    serde_json::to_value(value).expect("params")
}

fn hot_limiter_plan(loudness_db: f32, ceiling_db: f32) -> RenderPlan {
    let mut plan = example().plan;

    for track in &mut plan.tracks {
        track.inserts.clear();
    }

    for bus in &mut plan.buses {
        bus.inserts.clear();
    }

    plan.master.gain_db = 0.0;
    plan.master.inserts = vec![
        InsertPlan {
            kind: fx::LOUDNESS_GAIN.into(),
            params: params(&fx::LoudnessGainParams {
                gain_db: loudness_db,
            }),
        },
        InsertPlan {
            kind: fx::LIMITER.into(),
            params: params(&fx::LimiterParams {
                ceiling_db,
                release_ms: 120.0,
                lookahead_ms: 3.0,
            }),
        },
    ];

    plan
}

fn render(plan: &RenderPlan, frames: usize) -> Vec<f32> {
    let mut engine = Engine::new(plan, OutputMode::Export).expect("plan");
    let mut output = vec![0.0f32; frames * 2];

    engine.render_tracks_in_parallel();
    engine.process(&mut output);

    output
}

fn true_peak_db(samples: &[f32]) -> f32 {
    let metrics = loudness::measure(samples, RATE);

    loudness::linear_to_db(metrics.true_peak).unwrap_or(f32::NAN)
}

const SECTION_FROM: u64 = 500_870;
const SECTION_FRAMES: u64 = 96_000;

#[test]
fn limiter_holds_the_true_peak_ceiling_on_a_hot_mix() {
    for ceiling_db in [-1.0f32, -2.0, -6.0] {
        let plan = hot_limiter_plan(0.0, ceiling_db);
        let output = render_range(&plan, SECTION_FROM, SECTION_FROM + SECTION_FRAMES, 24_000)
            .expect("hot section renders");
        let measured = true_peak_db(&output);

        println!("[nodaw] hot mix, limiter ceiling {ceiling_db:.1} dBTP -> {measured:.3} dBTP");

        assert!(
            measured <= ceiling_db + 0.01,
            "true peak {measured:.3} dBTP exceeds the {ceiling_db:.1} dBTP ceiling"
        );
        assert!(output.iter().all(|sample| sample.is_finite()));
    }
}

#[test]
fn limiter_is_transparent_below_the_ceiling() {
    let mut quiet = example().plan;

    for track in &mut quiet.tracks {
        track.gain_db -= 12.0;
    }

    let limiter = |ceiling_db: f32| InsertPlan {
        kind: fx::LIMITER.into(),
        params: params(&fx::LimiterParams {
            ceiling_db,
            release_ms: 120.0,
            lookahead_ms: 3.0,
        }),
    };

    let mut open = quiet.clone();

    open.master.inserts.push(limiter(0.0));

    let mut limited = quiet;

    limited.master.inserts.push(limiter(-1.0));

    let dry = render_range(&open, SECTION_FROM, SECTION_FROM + SECTION_FRAMES, 24_000)
        .expect("open section renders");
    let processed = render_range(
        &limited,
        SECTION_FROM,
        SECTION_FROM + SECTION_FRAMES,
        24_000,
    )
    .expect("limited section renders");

    assert!(true_peak_db(&processed) <= -1.0 + 0.01);

    for (index, sample) in processed.iter().enumerate() {
        assert!(
            (sample - dry[index]).abs() < 1.0e-6,
            "limiter altered a signal below the ceiling at sample {index}"
        );
    }
}

#[test]
fn limiter_latency_is_bounded_and_reported() {
    let effect = EngineFactories::default()
        .effects
        .create(
            &InsertPlan {
                kind: fx::LIMITER.into(),
                params: params(&fx::LimiterParams {
                    ceiling_db: -1.0,
                    release_ms: 120.0,
                    lookahead_ms: 3.0,
                }),
            },
            RATE,
        )
        .expect("limiter");
    assert_eq!(effect.latency_frames(), 144);
    assert!(effect.latency_frames() <= 480);

    let engine = Engine::new(&example().plan, OutputMode::Export).expect("plan");

    assert_eq!(engine.latency_frames(), effect.latency_frames());
}

#[test]
fn example_mix_lands_on_the_streaming_target() {
    let fixture = example();
    let output = render(&fixture.plan, fixture.plan.duration_frames as usize);
    let metrics = loudness::measure(&output, RATE);
    let integrated = metrics.integrated_lufs.unwrap_or(f32::NAN);
    let measured_peak = loudness::linear_to_db(metrics.true_peak).unwrap_or(f32::NAN);

    println!(
        "[nodaw] example full: {integrated:.2} LUFS, {measured_peak:.2} dBTP, sample peak {:.4}",
        metrics.sample_peak
    );

    assert!(
        (integrated - STREAMING_TARGET_LUFS).abs() <= 1.0,
        "integrated {integrated:.2} LUFS misses the streaming target {STREAMING_TARGET_LUFS} ±1"
    );
    assert!(
        measured_peak <= -1.0 + 0.01,
        "true peak {measured_peak:.2} dBTP exceeds -1 dBTP"
    );
    assert_eq!(metrics.non_finite, 0);
}

#[test]
fn example_loop_export_lands_on_the_streaming_target() {
    let fixture = example();
    let exported = render_loop(
        &fixture.plan,
        fixture.loop_range.from_frame,
        fixture.loop_range.period_frames,
        LoopExportOptions::default(),
    )
    .expect("example loop renders");
    let metrics = loudness::measure(&exported.samples, RATE);
    let integrated = metrics.integrated_lufs.unwrap_or(f32::NAN);
    let measured_peak = loudness::linear_to_db(metrics.true_peak).unwrap_or(f32::NAN);

    println!(
        "[nodaw] example loop: {integrated:.2} LUFS, {measured_peak:.2} dBTP, steady {} policy {:?}, periods {}",
        exported.steady_state, exported.policy, exported.periods_rendered
    );

    assert!(
        (integrated - STREAMING_TARGET_LUFS).abs() <= 1.0,
        "loop integrated {integrated:.2} LUFS misses the streaming target ±1"
    );
    assert!(
        measured_peak <= -1.0 + 0.01,
        "loop true peak {measured_peak:.2} dBTP exceeds -1 dBTP"
    );
    assert!(exported.steady_state, "example loop never settled");
    assert_eq!(metrics.non_finite, 0);
}

#[test]
fn listen_analysis_reports_no_technical_faults_on_the_example() {
    use nodaw_dsp::analysis::render_range;

    let fixture = example();
    let from = fixture.loop_range.from_frame;
    let samples =
        render_range(&fixture.plan, from, from + 500_870, 24_000).expect("analysis range renders");
    let metrics = loudness::measure(&samples, RATE);
    let integrated = metrics.integrated_lufs.unwrap_or(f32::NAN);
    let measured_peak = loudness::linear_to_db(metrics.true_peak).unwrap_or(f32::NAN);

    println!(
        "[nodaw] listen range: {integrated:.2} LUFS, {measured_peak:.2} dBTP, non-finite {}",
        metrics.non_finite
    );

    assert_eq!(metrics.non_finite, 0);
    assert!(
        measured_peak <= -0.3,
        "ceiling fault: {measured_peak:.2} dBTP"
    );
    assert!(
        (integrated - STREAMING_TARGET_LUFS).abs() <= 1.5,
        "loudness contract: {integrated:.2} LUFS"
    );
    assert!(metrics.sample_peak > 0.0, "the range is silent");
}

#[test]
fn loudness_gain_converges_on_the_target() {
    let fixture = example();
    let mut plan = fixture.plan.clone();
    let gain_index = plan
        .master
        .inserts
        .iter()
        .position(|insert| insert.kind == fx::LOUDNESS_GAIN)
        .expect("the default chain carries a loudness gain");

    let mut render_with_gain = |gain_db: f32| {
        plan.master.inserts[gain_index].params = params(&fx::LoudnessGainParams { gain_db });

        let output = render_range(&plan, SECTION_FROM, SECTION_FROM + 30 * 48_000, 24_000)
            .expect("the window renders");

        loudness::measure(&output, RATE)
            .integrated_lufs
            .unwrap_or(f32::NAN)
    };

    let baseline = render_with_gain(0.0);
    let gain = STREAMING_TARGET_LUFS - baseline;
    let first = render_with_gain(gain);
    let correction = STREAMING_TARGET_LUFS - first;
    let second = render_with_gain(gain + correction);

    println!(
        "[nodaw] loudness gain: baseline {baseline:.2} LUFS, gain {gain:.2} dB -> {first:.2}, corrected {:.2} dB -> {second:.2}",
        gain + correction
    );

    assert!(
        (first - STREAMING_TARGET_LUFS).abs() <= 0.5,
        "first calibration step landed at {first:.2} LUFS"
    );
    assert!(
        (second - STREAMING_TARGET_LUFS).abs() <= 0.1,
        "calibration did not converge: {second:.2} LUFS"
    );

    let invalid = InsertPlan {
        kind: fx::LOUDNESS_GAIN.into(),
        params: params(&fx::LoudnessGainParams { gain_db: 30.0 }),
    };

    assert!(EngineFactories::default()
        .effects
        .create(&invalid, RATE)
        .is_err());
}

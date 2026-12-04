use nodaw_dsp::analysis::{loudness, spectrum};
use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::plan::*;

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

fn without_ducking(plan: &RenderPlan) -> RenderPlan {
    let mut copy = plan.clone();

    for track in &mut copy.tracks {
        track.inserts.retain(|insert| {
            !(insert.kind == "compressor"
                && insert
                    .params
                    .get("sidechain")
                    .is_some_and(|value| !value.is_null()))
        });
    }

    copy
}

fn render_section(plan: &RenderPlan, from: u64, frames: usize) -> Vec<f32> {
    let mut engine = Engine::new(plan, OutputMode::Export).expect("plan");
    let mut output = vec![0.0f32; frames * 2];

    engine.seek(from);

    let mut position = 0usize;

    while position < frames {
        let block = 4_096.min(frames - position);
        let slice = &mut output[position * 2..(position + block) * 2];

        engine.process(slice);
        position += block;
    }

    output
}

fn metrics(samples: &[f32]) -> (f32, f32) {
    let measured = loudness::measure(samples, 48_000.0);

    (
        measured.integrated_lufs.unwrap_or(f32::NAN),
        loudness::linear_to_db(measured.true_peak).unwrap_or(f32::NAN),
    )
}

#[test]
fn example_keeps_the_streaming_target_with_ducking() {
    let fixture = example();
    let frames = fixture.plan.duration_frames as usize;
    let mut engine = Engine::new(&fixture.plan, OutputMode::Export).expect("plan");
    let mut output = vec![0.0f32; frames * 2];

    engine.process(&mut output);

    let (integrated, true_peak) = metrics(&output);

    println!("[nodaw] auto-mix example with ducking: {integrated:.2} LUFS, {true_peak:.2} dBTP");

    assert!(
        (integrated - -14.0).abs() <= 1.0,
        "integrated {integrated:.2} LUFS misses the streaming target ±1"
    );
    assert!(true_peak <= -1.0 + 0.05, "true peak {true_peak:.2} dBTP");
}

#[test]
fn ducking_modulates_the_ducked_tracks_on_the_fixture() {
    let fixture = example();
    let section = fixture.loop_range.period_frames.min(4 * 48_000) as usize;
    let with = render_section(&fixture.plan, fixture.loop_range.from_frame, section);
    let without = render_section(
        &without_ducking(&fixture.plan),
        fixture.loop_range.from_frame,
        section,
    );
    let delta: Vec<f32> = with
        .iter()
        .zip(without.iter())
        .map(|(a, b)| a - b)
        .collect();
    let with_low = spectrum::band_energies(&with, 48_000.0)[0];
    let delta_low = spectrum::band_energies(&delta, 48_000.0)[0];
    let delta_peak = delta
        .iter()
        .fold(0.0f32, |peak, sample| peak.max(sample.abs()));
    let without_peak = without
        .iter()
        .fold(0.0f32, |peak, sample| peak.max(sample.abs()));
    let (with_lufs, with_peak) = metrics(&with);
    let (without_lufs, without_peak_db) = metrics(&without);
    let depth_db = delta_low - with_low;
    let peak_depth_db = 20.0 * libm::log10f((delta_peak / without_peak.max(1.0e-9)).max(1.0e-9));

    println!(
        "[nodaw] auto-mix section: with ducking {with_lufs:.2} LUFS {with_peak:.2} dBTP, without {without_lufs:.2} LUFS {without_peak_db:.2} dBTP; ducking low-band depth {depth_db:.2} dB, peak modulation {peak_depth_db:.2} dB"
    );

    assert!(depth_db < -12.0, "ducking is inaudible: {depth_db:.2} dB");
    assert!(depth_db > -30.0, "ducking is a mute: {depth_db:.2} dB");
    assert!(
        (0.2..=2.5).contains(&(without_lufs - with_lufs)),
        "ducking level cost is out of the musical window: {:.2} LU",
        without_lufs - with_lufs
    );
    assert!(
        peak_depth_db > -14.0,
        "ducking never reaches a musical depth: {peak_depth_db:.2} dB"
    );
}

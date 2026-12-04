use nodaw_dsp::analysis::{loudness, spectrum};
use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::plan::RenderPlan;

const RATE: f32 = 48_000.0;

#[derive(serde::Deserialize)]
struct Fixture {
    cases: Vec<Case>,
}

#[derive(serde::Deserialize)]
struct Case {
    id: String,
    #[allow(dead_code)]
    control: String,
    #[allow(dead_code)]
    value: Option<f32>,
    plan: RenderPlan,
}

fn fixture() -> Fixture {
    serde_json::from_str(include_str!(
        "../../../tests/Application/Audio/Config/control-audibility.fixture.json"
    ))
    .expect("control audibility fixture parses")
}

fn case<'a>(fixture: &'a Fixture, id: &str) -> &'a Case {
    fixture
        .cases
        .iter()
        .find(|case| case.id == id)
        .unwrap_or_else(|| panic!("fixture case {id} exists"))
}

fn render(case: &Case) -> Vec<f32> {
    let mut plan = case.plan.clone();

    plan.master.inserts.clear();
    plan.master.gain_db = 0.0;

    let mut engine = Engine::new(&plan, OutputMode::Export).expect("control plan");
    let mut output = vec![0.0f32; plan.duration_frames as usize * 2];

    engine.process(&mut output);

    output
}

fn rms(samples: &[f32]) -> f32 {
    let sum: f64 = samples
        .iter()
        .map(|sample| (*sample as f64) * (*sample as f64))
        .sum();

    (sum / samples.len().max(1) as f64).sqrt() as f32
}

fn db(value: f32) -> f32 {
    20.0 * value.max(1.0e-12).log10()
}

fn difference_db(left: &[f32], right: &[f32]) -> f32 {
    let difference: Vec<f32> = left
        .iter()
        .zip(right)
        .map(|(left, right)| left - right)
        .collect();

    db(rms(&difference) / rms(left).max(1.0e-12))
}

fn correlation(samples: &[f32]) -> f32 {
    let mut product = 0.0f64;
    let mut left_power = 0.0f64;
    let mut right_power = 0.0f64;

    for frame in samples.chunks_exact(2) {
        product += (frame[0] * frame[1]) as f64;
        left_power += (frame[0] * frame[0]) as f64;
        right_power += (frame[1] * frame[1]) as f64;
    }

    (product / (left_power * right_power).sqrt().max(1.0e-12)) as f32
}

fn side_mid_db(samples: &[f32]) -> f32 {
    let mut side = 0.0f64;
    let mut mid = 0.0f64;

    for frame in samples.chunks_exact(2) {
        let side_sample = (frame[0] - frame[1]) as f64;
        let mid_sample = (frame[0] + frame[1]) as f64;

        side += side_sample * side_sample;
        mid += mid_sample * mid_sample;
    }

    10.0 * (side / mid.max(1.0e-12)).log10() as f32
}

fn peak(samples: &[f32]) -> f32 {
    samples
        .iter()
        .fold(0.0f32, |peak, sample| peak.max(sample.abs()))
}

struct Metrics {
    lufs: f32,
    bands: [f32; 3],
}

fn measure(samples: &[f32]) -> Metrics {
    let loudness = loudness::measure(samples, RATE);
    let bands = spectrum::band_energies(samples, RATE);

    Metrics {
        lufs: loudness.integrated_lufs.unwrap_or(f32::NAN),
        bands,
    }
}

#[test]
fn brightness_moves_the_channel_tone_on_non_filter_sounds() {
    let fixture = fixture();

    for (dark_id, bright_id) in [
        ("brightness-bass-dark", "brightness-bass-bright"),
        ("brightness-drums-dark", "brightness-drums-bright"),
    ] {
        let dark = render(case(&fixture, dark_id));
        let bright = render(case(&fixture, bright_id));
        let dark_metrics = measure(&dark);
        let bright_metrics = measure(&bright);
        let high_delta = bright_metrics.bands[2] - dark_metrics.bands[2];
        let difference = difference_db(&dark, &bright);

        println!(
            "[nodaw] {dark_id} vs {bright_id}: high band {high_delta:+.2} dB, difference {difference:+.1} dB, LUFS {:.1}/{:.1}",
            dark_metrics.lufs, bright_metrics.lufs
        );

        assert!(
            high_delta >= 2.0,
            "{dark_id}: brightness changed the high band by only {high_delta:+.2} dB"
        );
        assert!(
            difference >= -12.0,
            "{dark_id}: brightness difference is inaudible at {difference:+.1} dB"
        );
    }

    let baseline_high = measure(&render(case(&fixture, "brightness-bass-baseline"))).bands[2];
    let dark_high = measure(&render(case(&fixture, "brightness-bass-dark"))).bands[2];
    let bright_high = measure(&render(case(&fixture, "brightness-bass-bright"))).bands[2];

    println!(
        "[nodaw] brightness bass baseline: high band {dark_high:.2} < {baseline_high:.2} < {bright_high:.2}"
    );

    assert!(
        dark_high < baseline_high && baseline_high < bright_high,
        "brightness baseline {baseline_high:.2} is not between {dark_high:.2} and {bright_high:.2}"
    );
}

#[test]
fn punch_shapes_attack_transients_on_percussive_material() {
    let fixture = fixture();
    let off = render(case(&fixture, "punch-drums-off"));
    let on = render(case(&fixture, "punch-drums-on"));
    let difference = difference_db(&off, &on);
    let off_metrics = measure(&off);
    let on_metrics = measure(&on);
    let off_peak = off
        .iter()
        .fold(0.0f32, |peak, sample| peak.max(sample.abs()));
    let on_peak = on
        .iter()
        .fold(0.0f32, |peak, sample| peak.max(sample.abs()));

    println!(
        "[nodaw] punch drums: difference {difference:+.1} dB, peak {:.3} -> {:.3}, LUFS {:.1} -> {:.1}",
        off_peak, on_peak, off_metrics.lufs, on_metrics.lufs
    );

    assert!(
        difference >= -18.0,
        "punch on a kit is inaudible at {difference:+.1} dB"
    );
    assert!(
        on_peak > off_peak,
        "punch did not raise the kit peak ({off_peak:.3} -> {on_peak:.3})"
    );

    let pad_off = render(case(&fixture, "punch-pad-off"));
    let pad_on = render(case(&fixture, "punch-pad-on"));
    let pad_difference = difference_db(&pad_off, &pad_on);

    println!("[nodaw] punch pad (documented scope): difference {pad_difference:+.1} dB");

    assert!(
        pad_difference <= -15.0,
        "punch changed a sustained pad by {pad_difference:+.1} dB; update the documented scope"
    );
}

#[test]
fn width_widens_without_dropping_the_track_level() {
    let fixture = fixture();
    let off = render(case(&fixture, "width-pad-off"));
    let on = render(case(&fixture, "width-pad-on"));
    let off_metrics = measure(&off);
    let on_metrics = measure(&on);
    let level_delta = on_metrics.lufs - off_metrics.lufs;
    let off_width = side_mid_db(&off);
    let on_width = side_mid_db(&on);
    let off_correlation = correlation(&off);
    let on_correlation = correlation(&on);

    println!(
        "[nodaw] width pad: LUFS {:.1} -> {:.1} ({level_delta:+.2} LU), side/mid {off_width:.1} -> {on_width:.1} dB, correlation {off_correlation:.3} -> {on_correlation:.3}",
        off_metrics.lufs, on_metrics.lufs
    );

    assert!(
        level_delta.abs() <= 0.75,
        "width moved the track level by {level_delta:+.2} LU"
    );
    assert!(
        on_width >= off_width + 0.5,
        "width did not widen the track (side/mid {off_width:.1} -> {on_width:.1} dB)"
    );
    assert!(
        on_correlation < off_correlation - 0.04,
        "width did not decorrelate the track (correlation {off_correlation:.3} -> {on_correlation:.3})"
    );
}

#[test]
fn drive_saturates_a_plain_synth() {
    let fixture = fixture();
    let off = render(case(&fixture, "drive-bass-off"));
    let on = render(case(&fixture, "drive-bass-on"));
    let difference = difference_db(&off, &on);
    let off_metrics = measure(&off);
    let on_metrics = measure(&on);
    let high_delta = on_metrics.bands[2] - off_metrics.bands[2];

    println!(
        "[nodaw] drive bass: difference {difference:+.1} dB, high band {high_delta:+.2} dB, LUFS {:.1} -> {:.1}, peak {:.3} -> {:.3}",
        off_metrics.lufs,
        on_metrics.lufs,
        peak(&off),
        peak(&on)
    );

    assert!(
        difference >= -10.0,
        "drive on a synth bass is inaudible at {difference:+.1} dB"
    );
    assert!(
        high_delta >= 0.5,
        "drive added no harmonics (high band {high_delta:+.2} dB)"
    );
}

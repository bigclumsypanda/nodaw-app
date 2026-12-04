use nodaw_dsp::analysis::loudness;
use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::plan::RenderPlan;

#[derive(serde::Deserialize)]
struct Fixture {
    combinations: Vec<Combination>,
}

#[derive(serde::Deserialize)]
struct Combination {
    intensity: u32,
    plan: RenderPlan,
}

const WINDOW_LU: f32 = 2.5;
const LIMITER_BUDGET_LU: f32 = 1.5;

fn render(plan: &RenderPlan) -> Vec<f32> {
    let mut engine = Engine::new(plan, OutputMode::Export).expect("combination plan");
    let mut output = vec![0.0f32; plan.duration_frames as usize * 2];

    engine.process(&mut output);

    output
}

fn without_limiter(plan: &RenderPlan) -> RenderPlan {
    let mut copy = plan.clone();

    copy.master
        .inserts
        .retain(|insert| insert.kind != "limiter");

    copy
}

#[test]
fn every_layer_combination_stays_in_the_documented_window() {
    let fixture: Fixture = serde_json::from_str(include_str!(
        "../../../tests/Application/Audio/Config/layer-headroom.fixture.json"
    ))
    .expect("layer headroom fixture parses");
    let mut rows: Vec<(u32, f32, f32, f32, f32)> = Vec::new();

    for combination in &fixture.combinations {
        let output = render(&combination.plan);
        let limited = loudness::measure(&output, 48_000.0);
        let unlimited = loudness::measure(&render(&without_limiter(&combination.plan)), 48_000.0);
        let lufs = limited.integrated_lufs.unwrap_or(f32::NAN);
        let true_peak = loudness::linear_to_db(limited.true_peak).unwrap_or(f32::NAN);
        let limiter_lu = unlimited.integrated_lufs.unwrap_or(f32::NAN) - lufs;

        rows.push((
            combination.intensity,
            lufs,
            true_peak,
            limited.sample_peak,
            limiter_lu,
        ));
    }

    for (intensity, lufs, true_peak, sample_peak, limiter_lu) in &rows {
        println!(
            "[nodaw] layer combination {intensity}: {lufs:.2} LUFS, {true_peak:.2} dBTP, sample peak {sample_peak:.3}, limiter contribution {limiter_lu:.2} LU"
        );
    }

    let min = rows.iter().map(|row| row.1).fold(f32::INFINITY, f32::min);
    let max = rows
        .iter()
        .map(|row| row.1)
        .fold(f32::NEG_INFINITY, f32::max);

    assert!(
        max - min <= WINDOW_LU,
        "combinations span {:.2} LU (window {WINDOW_LU}): {rows:?}",
        max - min
    );

    for (intensity, lufs, true_peak, sample_peak, limiter_lu) in &rows {
        assert!(lufs.is_finite(), "combination {intensity} is silent");
        assert!(
            *true_peak <= -1.0 + 0.05,
            "combination {intensity}: true peak {true_peak:.2} dBTP"
        );
        assert!(
            *sample_peak < 0.9,
            "combination {intensity}: sample peak {sample_peak:.3} at the safety ceiling"
        );
        assert!(
            *limiter_lu <= LIMITER_BUDGET_LU,
            "combination {intensity}: the limiter contributes {limiter_lu:.2} LU"
        );
    }
}

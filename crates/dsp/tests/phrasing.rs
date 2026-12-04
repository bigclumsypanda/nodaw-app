use nodaw_dsp::analysis::loudness;
use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::plan::{RenderPlan, INTERNAL_SAMPLE_RATE};

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct PhrasingFixture {
    bars_seconds: f32,
    arch: RenderPlan,
    flat: RenderPlan,
}

fn bar_loudness(plan: &RenderPlan, bar_seconds: f32) -> Vec<f32> {
    let rate = INTERNAL_SAMPLE_RATE as usize;
    let bar = (bar_seconds * rate as f32) as usize;
    let mut engine = Engine::new(plan, OutputMode::Export).expect("plan");
    let mut output = vec![0.0f32; bar * 4 * 2];

    engine.process(&mut output);

    (0..4)
        .map(|index| {
            let from = (index * bar + bar / 4) * 2;
            let to = (index * bar + bar * 3 / 4) * 2;

            loudness::measure(&output[from..to], rate as f32)
                .integrated_lufs
                .expect("audible bar")
        })
        .collect()
}

#[test]
fn an_arched_string_phrase_rises_and_falls() {
    let fixture: PhrasingFixture = serde_json::from_str(include_str!(
        "../../../tests/Application/Audio/Config/phrasing.fixture.json"
    ))
    .expect("phrasing fixture");
    let bar_seconds = fixture.bars_seconds;
    let arch = bar_loudness(&fixture.arch, bar_seconds);
    let flat = bar_loudness(&fixture.flat, bar_seconds);
    let peak = arch[1].max(arch[2]);
    let swing = |bars: &[f32]| {
        bars.iter().copied().fold(f32::MIN, f32::max)
            - bars.iter().copied().fold(f32::MAX, f32::min)
    };

    assert!(peak - arch[0] >= 1.0, "the arch does not rise: {arch:?}");
    assert!(peak - arch[3] >= 1.0, "the arch does not fall: {arch:?}");
    assert!(
        swing(&arch) > swing(&flat) + 1.0,
        "the arch is not shaped beyond the flat phrase: {arch:?} vs {flat:?}"
    );
}

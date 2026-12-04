use std::path::PathBuf;
use std::sync::atomic::AtomicBool;

use nodaw_dsp::analysis::loudness;
use nodaw_dsp::analysis::true_peak_16x;
use nodaw_dsp::export::calibrated_render;
use nodaw_dsp::offline::{write_wav, OfflineRenderOptions, OfflineRenderer, SampleFormat};
use nodaw_dsp::plan::RenderPlan;

fn target_lufs(target: &str) -> f32 {
    match target {
        "game" => -18.0,
        "trailer" => -12.0,
        "ebu" => -23.0,
        "apple" => -16.0,
        _ => -14.0,
    }
}

fn render(plan: &RenderPlan) -> Vec<f32> {
    let mut renderer =
        OfflineRenderer::new(plan, OfflineRenderOptions::default()).expect("renderer");
    let cancel = AtomicBool::new(false);

    renderer.render(&cancel, &mut |_, _| {}).expect("render")
}

fn main() {
    let out_dir = PathBuf::from(
        std::env::args()
            .nth(1)
            .unwrap_or_else(|| "/tmp/opencode/stylecard-matrix".into()),
    );

    std::fs::create_dir_all(&out_dir).expect("output dir");

    let fixture: serde_json::Value = serde_json::from_str(include_str!(
        "../../../tests/Application/Audio/Config/stylecard-matrix.fixture.json"
    ))
    .expect("style-card matrix fixture parses");

    println!(
        "song\ttarget\tbaseline_lufs\tcalibrated_lufs\tengine_tp\ttp16x\tcorrection_db\tframes"
    );

    for entry in fixture["songs"].as_array().expect("songs array") {
        let id = entry["id"].as_str().expect("id");
        let target_name = entry["target"].as_str().expect("target");
        let plan: RenderPlan = serde_json::from_value(entry["plan"].clone()).expect("plan");
        let target = target_lufs(target_name);
        let mut baseline: Option<Vec<f32>> = None;
        let mut renders = 0usize;
        let (samples, calibration) = calibrated_render(&plan, Some(target), |plan| {
            renders += 1;

            let rendered = render(plan);

            if renders == 1 {
                baseline = Some(rendered.clone());
            }

            Ok(rendered)
        })
        .expect("calibrated render");
        let baseline = baseline.expect("the first render is captured");
        let baseline_lufs = loudness::measure(&baseline, 48_000.0)
            .integrated_lufs
            .unwrap_or(f32::NAN);
        let metrics = loudness::measure(&samples, 48_000.0);
        let calibrated_lufs = metrics.integrated_lufs.unwrap_or(f32::NAN);
        let engine_peak = loudness::linear_to_db(metrics.true_peak).unwrap_or(f32::NAN);
        let reference_peak = loudness::linear_to_db(true_peak_16x(&samples, 2)).unwrap_or(f32::NAN);
        let correction = calibration.correction_db().unwrap_or(0.0);

        write_wav(
            &out_dir.join(format!("{id}-{target_name}-baseline.wav")),
            &baseline,
            SampleFormat::F32,
            48_000,
        )
        .expect("baseline wav");

        write_wav(
            &out_dir.join(format!("{id}-{target_name}.wav")),
            &samples,
            SampleFormat::F32,
            48_000,
        )
        .expect("calibrated wav");

        println!(
            "{id}\t{target}\t{baseline_lufs:.3}\t{calibrated_lufs:.3}\t{engine_peak:.3}\t{reference_peak:.3}\t{correction:+.3}\t{}",
            samples.len() / 2
        );
    }
}

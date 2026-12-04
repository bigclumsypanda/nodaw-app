use std::sync::atomic::AtomicBool;
use std::time::Instant;

use nodaw_dsp::offline::{OfflineRenderOptions, OfflineRenderer};
use nodaw_dsp::testing::fixture_plan;

fn main() {
    let plan = fixture_plan();
    let seconds = plan.duration_frames as f64 / nodaw_dsp::INTERNAL_SAMPLE_RATE as f64;
    let mut renderer = OfflineRenderer::new(&plan, OfflineRenderOptions::default()).expect("plan");
    let cancel = AtomicBool::new(false);
    let started = Instant::now();
    let samples = renderer.render(&cancel, &mut |_, _| {}).expect("render");
    let elapsed = started.elapsed().as_secs_f64();
    let mut peak = 0.0f32;

    for sample in &samples {
        peak = peak.max(sample.abs());
    }

    println!(
        "{{\"planSeconds\": {seconds:.3}, \"renderSeconds\": {elapsed:.4}, \"realtimeRatio\": {:.1}, \"frames\": {}, \"peak\": {peak:.4}}}",
        seconds / elapsed,
        samples.len() / 2,
    );
}

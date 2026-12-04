pub mod drums;
pub mod event;
pub mod listen_report;
pub mod loudness;
pub mod program;
pub mod seam;
pub mod spectrum;
pub mod stem;
pub mod stem_batch;
pub mod tonal;
pub mod true_peak;

use crate::engine::{chase_events, Engine, OutputMode};
use crate::plan::RenderPlan;
use crate::traits::EngineFactories;

pub use event::EventWindowMetrics;
pub use loudness::LoudnessMetrics;
pub use program::ProgramMetrics;
pub use seam::SeamMetrics;
pub use spectrum::Spectrogram;
pub use stem::StemMetrics;
pub use true_peak::true_peak_16x;

pub const METHOD_VERSION: &str = "analysis-v1";

pub const DEFAULT_PRE_ROLL_FRAMES: u64 = 24_000;

const BLOCK_FRAMES: usize = 4_096;

pub fn render_range(
    plan: &RenderPlan,
    from_frame: u64,
    to_frame: u64,
    pre_roll_frames: u64,
) -> Result<Vec<f32>, String> {
    render_range_with_factories(
        plan,
        from_frame,
        to_frame,
        pre_roll_frames,
        EngineFactories::default(),
    )
}

pub fn render_range_with_factories(
    plan: &RenderPlan,
    from_frame: u64,
    to_frame: u64,
    pre_roll_frames: u64,
    factories: EngineFactories,
) -> Result<Vec<f32>, String> {
    let mut ranges =
        render_ranges_with_factories(plan, &[(from_frame, to_frame)], pre_roll_frames, factories)?;

    Ok(ranges.remove(0))
}

pub fn render_ranges_with_factories(
    plan: &RenderPlan,
    ranges: &[(u64, u64)],
    pre_roll_frames: u64,
    factories: EngineFactories,
) -> Result<Vec<Vec<f32>>, String> {
    if ranges.is_empty() || ranges.iter().any(|(from, to)| to <= from) {
        return Err("analysis range must end after it starts".into());
    }

    let mut engine = Engine::with_factories(plan, OutputMode::Export, factories)
        .map_err(|error| error.to_string())?;

    engine.render_tracks_in_parallel();

    let mut rendered = Vec::with_capacity(ranges.len());

    for (from, to) in ranges {
        rendered.push(render_with(&mut engine, plan, *from, *to, pre_roll_frames));

        if let Some(failure) = engine.failure() {
            return Err(format!("render failed: {failure}"));
        }
    }

    Ok(rendered)
}

fn render_with(
    engine: &mut Engine,
    plan: &RenderPlan,
    from_frame: u64,
    to_frame: u64,
    pre_roll_frames: u64,
) -> Vec<f32> {
    let warmup = engine.latency_frames() as u64 + pre_roll_frames;
    let start = from_frame.saturating_sub(warmup);
    let end = to_frame;
    let frames = (end - start) as usize;
    let mut output = vec![0.0f32; frames * 2];
    let mut position = 0usize;

    engine.seek(start);
    engine.chase(&chase_events(plan, start));

    while position < frames {
        let block = BLOCK_FRAMES.min(frames - position);
        let slice = &mut output[position * 2..(position + block) * 2];

        engine.process(slice);
        position += block;
    }

    let skip = (from_frame - start) as usize;
    let wanted = (to_frame - from_frame) as usize;

    output[skip * 2..(skip + wanted) * 2].to_vec()
}

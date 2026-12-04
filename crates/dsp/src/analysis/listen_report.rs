use super::{event, loudness, seam, spectrum, METHOD_VERSION};

const MAX_TRANSIENTS: usize = 64;

pub struct ListenRange {
    pub from_frame: u64,
    pub to_frame: u64,
    pub pre_roll_frames: u64,
    pub period_frames: Option<u64>,
}

pub fn metrics(
    samples: &[f32],
    analysis: &spectrum::SpectrumAnalysis,
    range: &ListenRange,
) -> serde_json::Value {
    let loudness = loudness::measure(samples, 48_000.0);
    let event_window = event::event_window(samples, 48_000.0);
    let seam_metrics = range
        .period_frames
        .and_then(|period| seam::seam(samples, period as usize));

    serde_json::json!({
        "method": METHOD_VERSION,
        "range": { "fromFrame": range.from_frame, "toFrame": range.to_frame, "preRollFrames": range.pre_roll_frames },
        "loudness": loudness.to_json(),
        "eventWindow": event_window.to_json(),
        "bands": { "lowDb": analysis.bands[0], "midDb": analysis.bands[1], "highDb": analysis.bands[2] },
        "transients": analysis.transients.iter().take(MAX_TRANSIENTS).map(|transient| {
            serde_json::json!({ "frame": transient.frame, "strength": transient.strength })
        }).collect::<Vec<_>>(),
        "seam": seam_metrics.map(|metrics| serde_json::json!({
            "delta": metrics.delta,
            "derivativeDelta": metrics.derivative_delta,
            "periodRms": metrics.period_rms,
            "level": metrics.level,
        })),
        "frames": range.to_frame - range.from_frame,
    })
}

use nodaw_dsp::analysis::event::event_window;
use nodaw_dsp::plan::RenderPlan;
use serde::{Deserialize, Serialize};

use crate::security::error::CommandError;

use super::sfx_export::{
    active_window_metrics, render_sfx_samples, MAX_TARGET_RMS_DBFS, MIN_TARGET_RMS_DBFS,
};

pub const MAX_SFX_METRIC_PLANS: usize = 64;
const MAX_GAIN_CORRECTION_DB: f32 = 24.0;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SfxMetricsRequest {
    pub plans: Vec<RenderPlan>,
    #[serde(default)]
    pub target_rms_dbfs: Option<f32>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SfxMetricsEntry {
    pub duration_ms: Option<f32>,
    pub rms_dbfs: Option<f32>,
    pub peak_dbfs: Option<f32>,
    pub attack_ms: Option<f32>,
    pub centroid_hz: Option<f32>,
}

fn measure_plan(
    plan: &RenderPlan,
    target_rms_dbfs: Option<f32>,
    content_root: Option<&std::path::Path>,
) -> Result<SfxMetricsEntry, String> {
    let mut samples = render_sfx_samples(plan, content_root.map(std::path::Path::to_path_buf))?;

    if let Some(target) = target_rms_dbfs {
        let (rms, peak) = active_window_metrics(&samples);
        let mut correction = rms.map_or(0.0, |rms| {
            (target - rms).clamp(-MAX_GAIN_CORRECTION_DB, MAX_GAIN_CORRECTION_DB)
        });

        if let Some(peak) = peak {
            correction = correction.min(nodaw_dsp::safety::SAFETY_CEILING_DB - peak);
        }

        let gain = nodaw_dsp::dsp::gain_from_db(correction);

        for sample in &mut samples {
            *sample = (*sample * gain).clamp(-1.0, 1.0);
        }
    }

    let metrics = event_window(&samples, plan.sample_rate as f32);

    Ok(SfxMetricsEntry {
        duration_ms: metrics.duration_ms,
        rms_dbfs: metrics.rms_dbfs,
        peak_dbfs: metrics.peak_dbfs,
        attack_ms: metrics.attack_ms,
        centroid_hz: metrics.centroid_hz,
    })
}

#[tauri::command(rename = "analysis.sfx_metrics")]
pub async fn analysis_sfx_metrics(
    app: tauri::AppHandle,
    request: SfxMetricsRequest,
) -> Result<Vec<SfxMetricsEntry>, CommandError> {
    if request.plans.is_empty() || request.plans.len() > MAX_SFX_METRIC_PLANS {
        return Err(CommandError::service(format!(
            "sfx metrics take 1..{MAX_SFX_METRIC_PLANS} plans"
        )));
    }

    if request
        .target_rms_dbfs
        .is_some_and(|target| !target.is_finite())
    {
        return Err(CommandError::service(
            "targetRmsDbfs must be a finite number",
        ));
    }

    let target = request
        .target_rms_dbfs
        .map(|value| value.clamp(MIN_TARGET_RMS_DBFS, MAX_TARGET_RMS_DBFS));
    let plans = request.plans;
    let content_root = crate::commands::content::app_content_root(&app);

    tauri::async_runtime::spawn_blocking(move || -> Result<Vec<SfxMetricsEntry>, String> {
        plans
            .iter()
            .map(|plan| measure_plan(plan, target, content_root.as_deref()))
            .collect()
    })
    .await
    .map_err(|error| CommandError::service(format!("sfx metrics worker failed: {error}")))?
    .map_err(CommandError::service)
}

#[cfg(test)]
mod tests {
    use super::*;
    use nodaw_dsp::plan::{
        MasterPlan, PlanEvent, PlanEventKind, TempoMap, TrackPlan, INTERNAL_SAMPLE_RATE,
        PLAN_VERSION,
    };
    use nodaw_dsp::zzfx::{zzfx_plan, ZzfxParams};

    fn one_shot_plan() -> RenderPlan {
        RenderPlan {
            version: PLAN_VERSION,
            engine: "test".into(),
            gen: 1,
            sample_rate: INTERNAL_SAMPLE_RATE,
            duration_frames: 24_000,
            tempo_map: TempoMap {
                bpm: 120.0,
                changes: Vec::new(),
                meters: None,
            },
            tracks: vec![TrackPlan {
                id: "sfx".into(),
                instrument: zzfx_plan(ZzfxParams::default(), 0.0),
                gain_db: 0.0,
                pan: 0.0,
                mute: false,
                solo: false,
                bus: "master".into(),
                sends: Vec::new(),
                inserts: Vec::new(),
            }],
            buses: Vec::new(),
            master: MasterPlan {
                gain_db: 0.0,
                inserts: Vec::new(),
            },
            events: vec![PlanEvent {
                frame: 0,
                kind: PlanEventKind::NoteOn {
                    track: "sfx".into(),
                    id: 1,
                    pitch: 60,
                    velocity: 100,
                    articulation: None,
                    glide: false,
                },
            }],
            automation: Vec::new(),
            dependencies: Vec::new(),
            hash: "sfx-metrics-test".into(),
        }
    }

    #[test]
    fn measures_a_one_shot() {
        let entry = measure_plan(&one_shot_plan(), None, None).expect("render");
        let duration = entry.duration_ms.expect("active window");

        assert!(duration > 10.0 && duration < 2_000.0, "duration {duration}");
        assert!(entry.rms_dbfs.expect("rms") < 0.0);
        assert!(entry.peak_dbfs.expect("peak") < 0.0);
        assert!(entry.attack_ms.expect("attack") >= 0.0);
        assert!(entry.centroid_hz.expect("centroid") > 100.0);
    }

    #[test]
    fn level_match_moves_the_rms_toward_the_target() {
        let entry = measure_plan(&one_shot_plan(), Some(-18.0), None).expect("render");
        let rms = entry.rms_dbfs.expect("rms");

        assert!((rms - -18.0).abs() < 3.0, "RMS {rms} misses the target");
    }

    #[test]
    fn silent_plans_report_nulls() {
        let mut plan = one_shot_plan();

        plan.events.clear();

        let entry = measure_plan(&plan, None, None).expect("render");

        assert_eq!(entry.duration_ms, None);
        assert_eq!(entry.centroid_hz, None);
    }
}

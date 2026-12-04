use std::sync::atomic::{AtomicBool, Ordering};

use serde::{Deserialize, Serialize};

use super::{loudness, render_ranges_with_factories, stem, StemMetrics};
use crate::plan::RenderPlan;
use crate::traits::EngineFactories;

const MAX_WINDOW_FRAMES: u64 = 48_000 * 30;
const PRE_ROLL_FRAMES: u64 = 24_000;
const MAX_WORKERS: usize = 4;
const MAX_STEMS: usize = 96;
const MAX_WINDOWS: usize = 3;

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StemAnalysisItem {
    pub key: String,
    pub plan: RenderPlan,
    pub windows: Vec<StemWindow>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StemWindow {
    pub from_frame: u64,
    pub to_frame: u64,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StemAnalysisRequest {
    pub stems: Vec<StemAnalysisItem>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StemAnalysisResult {
    pub key: String,
    pub metrics: Option<StemMetrics>,
    pub window: Option<StemWindow>,
    pub error: Option<String>,
    pub cancelled: bool,
}

struct WindowJob {
    stem: usize,
    windows: Vec<usize>,
}

struct RenderedWindow {
    window: usize,
    level: f32,
    samples: Vec<f32>,
}

fn plan_jobs(stems: &[StemAnalysisItem], workers: usize) -> Vec<WindowJob> {
    let mut jobs: Vec<WindowJob> = stems
        .iter()
        .enumerate()
        .map(|(stem, item)| WindowJob {
            stem,
            windows: (0..item.windows.len()).collect(),
        })
        .collect();

    jobs.sort_by_key(|job| plays_plugins(&stems[job.stem].plan));

    while jobs.len() < workers {
        let Some(widest) = jobs.iter_mut().max_by_key(|job| job.windows.len()) else {
            break;
        };

        if widest.windows.len() < 2 {
            break;
        }

        let split = WindowJob {
            stem: widest.stem,
            windows: vec![widest.windows.pop().expect("two windows or more")],
        };

        jobs.push(split);
    }

    jobs
}

fn plays_plugins(plan: &crate::plan::RenderPlan) -> bool {
    let insert = |insert: &crate::plan::InsertPlan| insert.kind == crate::plugin::CLAP_FX;

    plan.tracks.iter().any(|track| {
        track.instrument.kind == crate::plugin::CLAP || track.inserts.iter().any(insert)
    }) || plan.buses.iter().any(|bus| bus.inserts.iter().any(insert))
        || plan.master.inserts.iter().any(insert)
}

fn render_job(
    item: &StemAnalysisItem,
    windows: &[usize],
    factories: EngineFactories,
) -> Result<Vec<RenderedWindow>, String> {
    let ranges: Vec<(u64, u64)> = windows
        .iter()
        .map(|&index| (item.windows[index].from_frame, item.windows[index].to_frame))
        .collect();
    let rendered = render_ranges_with_factories(&item.plan, &ranges, PRE_ROLL_FRAMES, factories)?;

    Ok(windows
        .iter()
        .copied()
        .zip(rendered)
        .map(|(window, samples)| RenderedWindow {
            window,
            level: loudness::measure_levels(&samples, 48_000.0)
                .integrated_lufs
                .unwrap_or(f32::NEG_INFINITY),
            samples,
        })
        .collect())
}

fn measure_loudest(item: &StemAnalysisItem, rendered: &[RenderedWindow]) -> StemAnalysisResult {
    let loudest = rendered.iter().max_by(|left, right| {
        left.level
            .total_cmp(&right.level)
            .then(right.window.cmp(&left.window))
    });

    match loudest {
        Some(loudest) => StemAnalysisResult {
            key: item.key.clone(),
            metrics: Some(stem::measure(&loudest.samples, 48_000.0)),
            window: Some(item.windows[loudest.window]),
            error: None,
            cancelled: false,
        },
        None => failed(item, "no window rendered".into()),
    }
}

fn failed(item: &StemAnalysisItem, error: String) -> StemAnalysisResult {
    StemAnalysisResult {
        key: item.key.clone(),
        metrics: None,
        window: None,
        error: Some(error),
        cancelled: false,
    }
}

pub fn analyze_stems(
    request: StemAnalysisRequest,
    factories: EngineFactories,
) -> Result<Vec<StemAnalysisResult>, String> {
    analyze_stems_until(request, factories, &AtomicBool::new(false))
}

pub fn analyze_stems_until(
    request: StemAnalysisRequest,
    factories: EngineFactories,
    cancel: &AtomicBool,
) -> Result<Vec<StemAnalysisResult>, String> {
    let invalid = request.stems.iter().find(|item| {
        item.windows.is_empty()
            || item.windows.len() > MAX_WINDOWS
            || item.windows.iter().any(|window| {
                window.to_frame <= window.from_frame
                    || window.to_frame - window.from_frame > MAX_WINDOW_FRAMES
            })
    });

    if let Some(item) = invalid {
        return Err(format!(
            "stem `{}`: 1..{MAX_WINDOWS} windows of 1..{MAX_WINDOW_FRAMES} frames each",
            item.key
        ));
    }

    if request.stems.len() > MAX_STEMS {
        return Err(format!("at most {MAX_STEMS} stems per request"));
    }

    let stems = request.stems;
    let workers = std::thread::available_parallelism()
        .map_or(MAX_WORKERS, |count| count.get())
        .min(MAX_WORKERS);
    let jobs = plan_jobs(&stems, workers);
    let queue = std::sync::Mutex::new(jobs);
    let rendered = std::sync::Mutex::new(Vec::new());
    let errors = std::sync::Mutex::new(Vec::new());
    let unfinished = std::sync::Mutex::new(Vec::new());
    let running = {
        let queue = queue
            .lock()
            .map_err(|_| "stem analysis lock is poisoned".to_owned())?;

        workers.min(queue.len().max(1))
    };

    std::thread::scope(|scope| {
        for _ in 0..running {
            scope.spawn(|| {
                let _scope = crate::offline::cancel_scope(cancel);
                // The closure drops the queue guard before the job renders.
                let next = || queue.lock().ok().and_then(|mut jobs| jobs.pop());

                while let Some(job) = next() {
                    if cancel.load(Ordering::Relaxed) {
                        if let Ok(mut stems) = unfinished.lock() {
                            stems.push(job.stem);
                        }

                        continue;
                    }

                    let result = render_job(&stems[job.stem], &job.windows, factories.clone());

                    if cancel.load(Ordering::Relaxed) {
                        if let Ok(mut stems) = unfinished.lock() {
                            stems.push(job.stem);
                        }

                        continue;
                    }

                    match result {
                        Ok(windows) => {
                            if let Ok(mut done) = rendered.lock() {
                                done.extend(windows.into_iter().map(|window| (job.stem, window)));
                            }
                        }
                        Err(error) => {
                            if let Ok(mut failures) = errors.lock() {
                                failures.push((job.stem, error));
                            }
                        }
                    }
                }
            });
        }
    });

    let rendered = rendered
        .into_inner()
        .map_err(|_| "stem analysis lock is poisoned".to_owned())?;
    let errors = errors
        .into_inner()
        .map_err(|_| "stem analysis lock is poisoned".to_owned())?;
    let unfinished = unfinished
        .into_inner()
        .map_err(|_| "stem analysis lock is poisoned".to_owned())?;

    let mut buckets: Vec<Vec<RenderedWindow>> = stems.iter().map(|_| Vec::new()).collect();

    for (stem, window) in rendered {
        buckets[stem].push(window);
    }

    let measured = std::sync::Mutex::new(Vec::with_capacity(stems.len()));
    let pending = std::sync::Mutex::new(buckets.into_iter().enumerate().collect::<Vec<_>>());

    std::thread::scope(|scope| {
        for _ in 0..workers.min(stems.len()).max(1) {
            scope.spawn(|| {
                let next = || pending.lock().ok().and_then(|mut stems| stems.pop());

                while let Some((index, windows)) = next() {
                    let item = &stems[index];
                    let result = if unfinished.contains(&index) {
                        StemAnalysisResult {
                            cancelled: true,
                            ..failed(item, "the analysis was canceled".into())
                        }
                    } else {
                        match errors.iter().find(|(stem, _)| *stem == index) {
                            Some((_, error)) => failed(item, error.clone()),
                            None => measure_loudest(item, &windows),
                        }
                    };

                    if let Ok(mut done) = measured.lock() {
                        done.push((index, result));
                    }
                }
            });
        }
    });

    let mut measured = measured
        .into_inner()
        .map_err(|_| "stem analysis lock is poisoned".to_owned())?;

    measured.sort_by_key(|(index, _)| *index);

    Ok(measured.into_iter().map(|(_, result)| result).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn window(from_seconds: u64, to_seconds: u64) -> StemWindow {
        StemWindow {
            from_frame: 48_000 * from_seconds,
            to_frame: 48_000 * to_seconds,
        }
    }

    #[test]
    fn the_loudest_candidate_window_is_the_one_measured() {
        let request = StemAnalysisRequest {
            stems: vec![StemAnalysisItem {
                key: "pad".into(),
                plan: tone_plan(-18.0),
                windows: vec![window(0, 8), window(11, 19)],
            }],
        };
        let results = analyze_stems(request, EngineFactories::default()).expect("analysis");

        assert_eq!(results[0].window, Some(window(11, 19)));
        assert!(results[0]
            .metrics
            .as_ref()
            .and_then(|metrics| metrics.integrated_lufs)
            .is_some());
    }

    #[test]
    fn a_cancelled_batch_reports_its_stems_cancelled_not_failed() {
        let request = StemAnalysisRequest {
            stems: vec![StemAnalysisItem {
                key: "pad".into(),
                plan: tone_plan(-18.0),
                windows: vec![window(0, 8)],
            }],
        };
        let results =
            analyze_stems_until(request, EngineFactories::default(), &AtomicBool::new(true))
                .expect("analysis");

        assert!(results[0].cancelled);
        assert!(results[0].metrics.is_none());
    }

    fn tone_plan(gain_db: f32) -> RenderPlan {
        let fixture: serde_json::Value = serde_json::from_str(include_str!(
            "../../../../tests/Application/Audio/Config/example-plan.fixture.json"
        ))
        .expect("fixture");
        let mut plan: RenderPlan = serde_json::from_value(fixture["plan"].clone()).expect("plan");

        plan.tracks.truncate(1);
        plan.tracks[0].gain_db = gain_db;
        plan.tracks[0].inserts.clear();
        plan.buses.clear();
        plan.master.inserts.clear();
        plan.tracks[0].bus = "master".into();
        plan.tracks[0].sends.clear();
        let track = plan.tracks[0].id.clone();
        plan.events.retain(|event| event.kind.track() == track);
        plan
    }

    #[test]
    fn a_lone_stem_spreads_its_windows_and_a_full_batch_keeps_one_engine_per_stem() {
        let stem = |key: &str| StemAnalysisItem {
            key: key.into(),
            plan: tone_plan(-18.0),
            windows: vec![window(0, 4), window(4, 8), window(8, 12)],
        };
        let lone = plan_jobs(&[stem("mix")], 4);
        let full = plan_jobs(&[stem("a"), stem("b"), stem("c"), stem("d")], 4);

        assert_eq!(lone.len(), 3);
        assert!(lone.iter().all(|job| job.windows.len() == 1));
        assert_eq!(full.len(), 4);
        assert!(full.iter().all(|job| job.windows.len() == 3));
    }

    #[test]
    fn a_stem_six_db_hotter_measures_six_db_louder() {
        let request = StemAnalysisRequest {
            stems: vec![
                StemAnalysisItem {
                    key: "quiet".into(),
                    plan: tone_plan(-18.0),
                    windows: vec![window(11, 19)],
                },
                StemAnalysisItem {
                    key: "loud".into(),
                    plan: tone_plan(-12.0),
                    windows: vec![window(11, 19)],
                },
            ],
        };
        let results = analyze_stems(request, EngineFactories::default()).expect("analysis");
        let lufs = |key: &str| {
            results
                .iter()
                .find(|result| result.key == key)
                .and_then(|result| result.metrics.as_ref()?.integrated_lufs)
        };

        assert_eq!(results[0].key, "quiet", "results keep the request order");

        let (quiet, loud) = (
            lufs("quiet").expect("quiet lufs"),
            lufs("loud").expect("loud lufs"),
        );

        assert!(
            (loud - quiet - 6.0).abs() < 0.3,
            "loud {loud} quiet {quiet}"
        );
    }
}

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use nodaw_dsp::analysis::stem_batch::{
    analyze_stems_until, StemAnalysisItem, StemAnalysisRequest, StemAnalysisResult,
};
use nodaw_dsp::factories::DefaultInstrumentFactory;
use nodaw_dsp::traits::EngineFactories;
use serde::Deserialize;

use crate::plugin_host::render_modes::RenderModes;
use crate::security::error::CommandError;

static STEM_ANALYSIS: Mutex<()> = Mutex::new(());

static RUNNING: Mutex<Option<(String, Arc<AtomicBool>)>> = Mutex::new(None);

// Bump when a measurement of the same stem would come out differently.
const CACHE_VERSION: u32 = 5;
const CACHE_ENTRIES: usize = 8_192;
const CACHE_FOLDER: &str = "stem-measurements";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StemsRequest {
    stems: Vec<StemAnalysisItem>,
    #[serde(default)]
    channel: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CancelStemsRequest {
    channel: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CachedStemsRequest {
    keys: Vec<String>,
}

const MAX_CACHED_KEYS: usize = 512;

#[tauri::command(rename = "analysis.cached_stems")]
pub async fn analysis_cached_stems(
    app: tauri::AppHandle,
    request: CachedStemsRequest,
) -> Result<Vec<serde_json::Value>, CommandError> {
    use tauri::Manager;

    let Ok(dir) = app.path().app_cache_dir() else {
        return Ok(Vec::new());
    };
    let dir = dir.join(CACHE_FOLDER);

    tauri::async_runtime::spawn_blocking(move || {
        request
            .keys
            .iter()
            .take(MAX_CACHED_KEYS)
            .filter_map(|key| cached(&dir, key))
            .collect()
    })
    .await
    .map_err(|error| CommandError::service(format!("stem cache worker failed: {error}")))
}

#[tauri::command(rename = "analysis.stems")]
pub async fn analysis_stems(
    app: tauri::AppHandle,
    request: StemsRequest,
) -> Result<Vec<serde_json::Value>, CommandError> {
    use tauri::Manager;

    let content_root = crate::commands::content::app_content_root(&app);
    let factories = crate::plugin_host::wrap(
        EngineFactories {
            instruments: Arc::new(DefaultInstrumentFactory::exporting(content_root)),
            effects: EngineFactories::default().effects,
        },
        &crate::plugin_host::plugins(),
        crate::plugin_host::Mode::Offline,
    );
    let cache = app
        .path()
        .app_cache_dir()
        .ok()
        .map(|dir| dir.join(CACHE_FOLDER));

    tauri::async_runtime::spawn_blocking(move || {
        let _turn = STEM_ANALYSIS
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);

        measure_cached(request, cache.as_deref(), |batch, cancel| {
            let measured = crate::background::run(crate::background::Priority::Normal, || {
                analyze_with_plugins(
                    batch,
                    &factories,
                    &crate::plugin_host::hub().render_modes,
                    cancel,
                )
            });

            crate::memory::release_soon();

            measured
        })
    })
    .await
    .map_err(|error| CommandError::service(format!("stem analysis worker failed: {error}")))?
    .map_err(CommandError::service)
}

#[tauri::command(rename = "analysis.cancel_stems")]
pub fn analysis_cancel_stems(request: CancelStemsRequest) {
    let running = RUNNING
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);

    if let Some((channel, cancel)) = running.as_ref() {
        if *channel == request.channel {
            cancel.store(true, Ordering::Relaxed);
        }
    }
}

fn measure_cached(
    request: StemsRequest,
    cache: Option<&Path>,
    measure: impl FnOnce(&StemAnalysisRequest, &AtomicBool) -> Result<Vec<StemAnalysisResult>, String>,
) -> Result<Vec<serde_json::Value>, String> {
    let mut results: Vec<Option<serde_json::Value>> = request
        .stems
        .iter()
        .map(|item| cache.and_then(|dir| cached(dir, &item.key)))
        .collect();
    let missing = StemAnalysisRequest {
        stems: request
            .stems
            .into_iter()
            .zip(&results)
            .filter(|(_, kept)| kept.is_none())
            .map(|(item, _)| item)
            .collect(),
    };

    if missing.stems.is_empty() {
        return Ok(results.into_iter().flatten().collect());
    }

    let cancel = Arc::new(AtomicBool::new(false));

    *RUNNING
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner) = request
        .channel
        .map(|channel| (channel, Arc::clone(&cancel)));

    let measured = measure(&missing, &cancel);

    *RUNNING
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner) = None;

    let mut fresh = measured?.into_iter();

    for slot in results.iter_mut().filter(|slot| slot.is_none()) {
        let Some(result) = fresh.next() else {
            break;
        };
        let value = serde_json::to_value(&result).map_err(|error| error.to_string())?;

        if let (Some(dir), true) = (cache, result.metrics.is_some()) {
            keep(dir, &result.key, &value);
        }

        *slot = Some(value);
    }

    if let Some(dir) = cache {
        prune(dir, CACHE_ENTRIES);
    }

    Ok(results.into_iter().flatten().collect())
}

fn cache_file(dir: &Path, key: &str) -> Option<PathBuf> {
    let plain = !key.is_empty()
        && key.len() <= 160
        && key
            .chars()
            .all(|character| character.is_ascii_alphanumeric() || character == '-');

    plain.then(|| dir.join(format!("v{CACHE_VERSION}-{key}.json")))
}

fn cached(dir: &Path, key: &str) -> Option<serde_json::Value> {
    let path = cache_file(dir, key)?;
    let value: serde_json::Value = serde_json::from_slice(&std::fs::read(&path).ok()?).ok()?;

    if value.get("key").and_then(serde_json::Value::as_str) != Some(key)
        || value.get("metrics").is_none_or(serde_json::Value::is_null)
    {
        return None;
    }

    if let Ok(file) = std::fs::File::options().append(true).open(&path) {
        let _ = file.set_modified(std::time::SystemTime::now());
    }

    Some(value)
}

fn keep(dir: &Path, key: &str, value: &serde_json::Value) {
    let Some(path) = cache_file(dir, key) else {
        return;
    };
    let Ok(bytes) = serde_json::to_vec(value) else {
        return;
    };
    let partial = path.with_extension("partial");

    if std::fs::create_dir_all(dir).is_ok()
        && std::fs::write(&partial, bytes).is_ok()
        && std::fs::rename(&partial, &path).is_err()
    {
        let _ = std::fs::remove_file(&partial);
    }
}

fn prune(dir: &Path, limit: usize) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    let mut files: Vec<(std::time::SystemTime, PathBuf)> = entries
        .flatten()
        .filter_map(|entry| {
            let modified = entry.metadata().ok()?.modified().ok()?;

            Some((modified, entry.path()))
        })
        .collect();

    if files.len() <= limit {
        return;
    }

    files.sort();

    for (_, path) in &files[..files.len() - limit * 3 / 4] {
        let _ = std::fs::remove_file(path);
    }
}

pub(crate) fn analyze_with_plugins(
    request: &StemAnalysisRequest,
    factories: &EngineFactories,
    modes: &RenderModes,
    cancel: &AtomicBool,
) -> Result<Vec<StemAnalysisResult>, String> {
    let mut stops = modes.stops();
    let mut results = analyze_stems_until(request.clone(), factories.clone(), cancel)?;

    for _ in 0..crate::plugin_host::render_modes::RETRIES {
        let failed: HashSet<&str> = results
            .iter()
            .filter(|result| result.error.is_some() && !result.cancelled)
            .map(|result| result.key.as_str())
            .collect();

        if failed.is_empty() || modes.stops() == stops {
            break;
        }

        stops = modes.stops();

        let again = StemAnalysisRequest {
            stems: request
                .stems
                .iter()
                .filter(|stem| failed.contains(stem.key.as_str()))
                .cloned()
                .collect(),
        };

        for result in analyze_stems_until(again, factories.clone(), cancel)? {
            if let Some(slot) = results.iter_mut().find(|slot| slot.key == result.key) {
                *slot = result;
            }
        }
    }

    Ok(results)
}

#[cfg(test)]
mod tests {
    use super::*;
    use nodaw_dsp::analysis::stem_batch::StemWindow;

    fn item(key: &str) -> StemAnalysisItem {
        let fixture: serde_json::Value = serde_json::from_str(include_str!(
            "../../../tests/Application/Audio/Config/example-plan.fixture.json"
        ))
        .expect("fixture");

        StemAnalysisItem {
            key: key.into(),
            plan: serde_json::from_value(fixture["plan"].clone()).expect("plan"),
            windows: vec![StemWindow {
                from_frame: 0,
                to_frame: 48_000,
            }],
        }
    }

    fn request(keys: &[&str]) -> StemsRequest {
        StemsRequest {
            stems: keys.iter().map(|key| item(key)).collect(),
            channel: Some("playback".into()),
        }
    }

    fn fake(
        asked: &mut Vec<String>,
    ) -> impl FnMut(&StemAnalysisRequest, &AtomicBool) -> Result<Vec<StemAnalysisResult>, String> + '_
    {
        move |batch, _| {
            let quiet = nodaw_dsp::analysis::stem::measure(&vec![0.0; 9_600], 48_000.0);

            Ok(batch
                .stems
                .iter()
                .map(|stem| {
                    asked.push(stem.key.clone());

                    let cancelled = stem.key.starts_with("cancelled");

                    StemAnalysisResult {
                        key: stem.key.clone(),
                        metrics: (!cancelled).then(|| quiet.clone()),
                        window: Some(stem.windows[0]),
                        error: cancelled.then(|| "cancelled".into()),
                        cancelled,
                    }
                })
                .collect())
        }
    }

    #[test]
    fn a_kept_measurement_is_not_rendered_again_and_a_cancelled_one_is_not_kept() {
        let dir = tempfile::tempdir().expect("dir");
        let mut asked = Vec::new();

        let first = measure_cached(
            request(&["a-1", "cancelled-2"]),
            Some(dir.path()),
            fake(&mut asked),
        )
        .expect("first");

        assert_eq!(first.len(), 2);
        assert_eq!(asked, ["a-1", "cancelled-2"]);

        asked.clear();

        let second = measure_cached(
            request(&["cancelled-2", "a-1", "b-3"]),
            Some(dir.path()),
            fake(&mut asked),
        )
        .expect("second");

        assert_eq!(asked, ["cancelled-2", "b-3"], "a-1 comes from the cache");

        let keys: Vec<&str> = second
            .iter()
            .map(|result| result["key"].as_str().expect("key"))
            .collect();

        assert_eq!(
            keys,
            ["cancelled-2", "a-1", "b-3"],
            "in the request's order"
        );
        assert_eq!(second[1], first[0]);
    }

    #[test]
    fn only_plain_keys_name_cache_files() {
        let dir = Path::new("cache");

        assert!(cache_file(dir, "0f3a-0000beef").is_some());
        assert!(cache_file(dir, "../escape").is_none());
        assert!(cache_file(dir, "").is_none());
    }
}

use std::path::Path;
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::sync::Arc;
use std::sync::Mutex;

use nodaw_dsp::analysis::loudness;
use nodaw_dsp::export::{render_mastered_stems_to_dir, render_stems_to_dir, StemExportSummary};
use nodaw_dsp::factories::DefaultInstrumentFactory;
use nodaw_dsp::offline::{OfflineRenderOptions, SampleFormat};
use nodaw_dsp::plan::RenderPlan;
use nodaw_dsp::traits::EngineFactories;
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::commands::export::{safe_credits, verify_plan_packs};
use crate::filesystem::atomic_write;
use crate::security::error::CommandError;
use crate::security::path_guard::PathGuard;

const STEM_TAIL_SECONDS: f32 = 5.0;
const STEM_BLOCK_FRAMES: usize = 4_096;
const MAX_STEM_BYTES: u64 = 8 * 1024 * 1024 * 1024;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExportStemsRequest {
    pub plan: RenderPlan,
    #[serde(default)]
    pub mode: Option<String>,
    #[serde(default)]
    pub credits: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportStemFile {
    pub kind: String,
    pub id: String,
    pub path: String,
    pub frames: u64,
    pub peak_db: Option<f32>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportStemsResult {
    pub directory: String,
    pub files: Vec<ExportStemFile>,
    pub frames: u64,
    pub warnings: Vec<String>,
    pub credits_path: Option<String>,
}

fn lock_error(_: std::sync::PoisonError<std::sync::MutexGuard<'_, PathGuard>>) -> CommandError {
    CommandError::service("path guard lock is poisoned")
}

pub(crate) fn stem_factories(content_root: Option<PathBuf>) -> EngineFactories {
    let defaults = EngineFactories::default();

    crate::plugin_host::wrap(
        EngineFactories {
            instruments: Arc::new(DefaultInstrumentFactory::exporting(content_root)),
            effects: defaults.effects,
        },
        &crate::plugin_host::plugins(),
        crate::plugin_host::Mode::Offline,
    )
}

fn files_result(directory: &Path, summary: StemExportSummary) -> ExportStemsResult {
    let files = summary
        .files
        .into_iter()
        .map(|file| ExportStemFile {
            kind: file.kind,
            id: file.id,
            path: file.path.to_string_lossy().into_owned(),
            frames: file.frames,
            peak_db: loudness::linear_to_db(file.peak),
        })
        .collect();

    ExportStemsResult {
        directory: directory.to_string_lossy().into_owned(),
        files,
        frames: summary.frames,
        warnings: summary.warnings,
        credits_path: None,
    }
}

pub fn render_stems_into(
    plan: &RenderPlan,
    factories: EngineFactories,
    directory: &Path,
    mode: Option<&str>,
    credits: Option<&str>,
) -> Result<ExportStemsResult, String> {
    let mastered = match mode.unwrap_or("premaster") {
        "premaster" => false,
        "mastered" => true,
        other => return Err(format!("unknown stem mode `{other}`")),
    };
    let stems = if mastered {
        plan.buses.len() as u64
    } else {
        (plan.tracks.len() + plan.buses.len() + 2) as u64
    };
    let estimated = plan
        .duration_frames
        .saturating_mul(stems)
        .saturating_mul(2 * 4);

    if estimated > MAX_STEM_BYTES {
        return Err(format!(
            "stem export would write about {:.1} GB; shorten the plan or split the project",
            estimated as f64 / (1024.0 * 1024.0 * 1024.0)
        ));
    }

    let options = OfflineRenderOptions {
        block_frames: STEM_BLOCK_FRAMES,
        max_tail_seconds: STEM_TAIL_SECONDS,
    };
    let cancel = AtomicBool::new(false);
    let summary = if mastered {
        render_mastered_stems_to_dir(
            plan,
            options,
            factories,
            SampleFormat::F32,
            directory,
            credits,
            &cancel,
        )
    } else {
        render_stems_to_dir(
            plan,
            options,
            factories,
            SampleFormat::F32,
            directory,
            credits,
            &cancel,
        )
    }
    .map_err(|error| error.to_string())?;
    let mut result = files_result(directory, summary);

    if let Some(text) = credits.filter(|text| !text.trim().is_empty()) {
        let path = directory.join("credits.txt");

        atomic_write(&path, text.as_bytes())
            .map_err(|error| format!("cannot write credits.txt: {error}"))?;
        result.credits_path = Some(path.to_string_lossy().into_owned());
    }

    Ok(result)
}

#[tauri::command(rename = "export.stems")]
pub async fn export_stems(
    app: tauri::AppHandle,
    guard: State<'_, Mutex<PathGuard>>,
    request: ExportStemsRequest,
) -> Result<Option<ExportStemsResult>, CommandError> {
    let picked = rfd::AsyncFileDialog::new()
        .set_title("Choose a folder for the stems")
        .pick_folder()
        .await;
    let Some(folder) = picked else {
        return Ok(None);
    };
    let (directory, factories, content_root) = {
        let mut guard = guard.lock().map_err(lock_error)?;
        let directory = guard.register_user_selected_directory(folder.path().to_path_buf())?;
        let content_root = crate::commands::content::resolve_content_root(&guard).ok();

        (
            directory,
            stem_factories(content_root.clone()),
            content_root,
        )
    };
    let credits = safe_credits(request.credits.clone());
    let result = tauri::async_runtime::spawn_blocking(move || {
        crate::commands::export_progress::reporting(&app, || {
            if let Some(root) = content_root.as_deref() {
                verify_plan_packs(root, &request.plan)?;
            }

            let written = crate::background::run(crate::background::Priority::User, || {
                crate::plugin_host::retrying(|| {
                    render_stems_into(
                        &request.plan,
                        factories.clone(),
                        &directory,
                        request.mode.as_deref(),
                        credits.as_deref(),
                    )
                })
            });

            crate::memory::release_soon();

            written
        })
    })
    .await
    .map_err(|error| CommandError::service(format!("stem export worker failed: {error}")))?
    .map_err(CommandError::service)?;

    Ok(Some(result))
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Scratch(tempfile::TempDir);

    impl std::ops::Deref for Scratch {
        type Target = std::path::Path;

        fn deref(&self) -> &std::path::Path {
            self.0.path()
        }
    }

    impl AsRef<std::path::Path> for Scratch {
        fn as_ref(&self) -> &std::path::Path {
            self.0.path()
        }
    }

    fn temp_dir(tag: &str) -> Scratch {
        Scratch(
            tempfile::Builder::new()
                .prefix(&format!("nodaw-stems-command-{tag}-"))
                .tempdir()
                .expect("stem dir"),
        )
    }

    #[test]
    fn renders_stems_with_credits_into_the_folder() {
        let plan = nodaw_dsp::testing::fixture_plan();
        let dir = temp_dir("files");
        let result = render_stems_into(
            &plan,
            EngineFactories::default(),
            &dir,
            None,
            Some("Salamander Grand Piano — CC-BY-3.0, Alexander Holm"),
        )
        .expect("stem export");

        assert_eq!(
            result.files.len(),
            plan.tracks.len() + plan.buses.len() + 2,
            "track + bus stems + premaster + master"
        );
        assert!(result.frames > 0);
        assert_eq!(
            result.credits_path.as_deref(),
            Some(
                dir.join("credits.txt")
                    .to_string_lossy()
                    .into_owned()
                    .as_str()
            )
        );
        assert!(dir.join("credits.txt").exists());
        assert!(result.files.iter().all(|file| file.peak_db.is_some()));
        assert!(result
            .files
            .iter()
            .any(|file| file.path.ends_with("premaster.wav")));
        assert!(result
            .files
            .iter()
            .any(|file| file.path.ends_with("master.wav")));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_creditless_export_writes_no_credits_file() {
        let plan = nodaw_dsp::testing::fixture_plan();
        let dir = temp_dir("nocredits");
        let result = render_stems_into(&plan, EngineFactories::default(), &dir, None, None)
            .expect("stem export");

        assert!(result.credits_path.is_none());
        assert!(!dir.join("credits.txt").exists());

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn mastered_mode_writes_one_file_per_bus() {
        let plan = nodaw_dsp::testing::fixture_plan();
        let dir = temp_dir("mastered");
        let result = render_stems_into(
            &plan,
            EngineFactories::default(),
            &dir,
            Some("mastered"),
            None,
        )
        .expect("mastered stems");

        assert_eq!(result.files.len(), plan.buses.len());
        assert!(result.files.iter().all(|file| file.kind == "mastered"));
        assert!(result
            .files
            .iter()
            .all(|file| file.path.contains("mastered-")));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn rejects_an_unknown_stem_mode() {
        let plan = nodaw_dsp::testing::fixture_plan();
        let error = render_stems_into(
            &plan,
            EngineFactories::default(),
            &temp_dir("mode"),
            Some("loud"),
            None,
        )
        .expect_err("unknown mode");

        assert!(error.contains("unknown stem mode"), "{error}");
    }

    #[test]
    fn rejects_a_stem_export_that_would_fill_the_disk() {
        let mut plan = nodaw_dsp::testing::fixture_plan();

        plan.duration_frames = u64::MAX;

        let error = render_stems_into(
            &plan,
            EngineFactories::default(),
            &temp_dir("huge"),
            None,
            None,
        )
        .expect_err("size guard");

        assert!(error.contains("GB"), "{error}");
    }
}

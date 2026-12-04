use std::sync::{atomic::AtomicBool, Mutex};

use nodaw_dsp::offline::{OfflineError, OfflineRenderOptions, OfflineRenderer};
use nodaw_dsp::plan::RenderPlan;
use nodaw_dsp::traits::EngineFactories;
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::commands::export::{safe_credits, safe_suggested_name, verify_plan_packs};
use crate::commands::mp3_encode::Mp3Encoder;
use crate::commands::song_cover::CoverCache;
use crate::commands::song_tags::{SongTags, TagContainer};
use crate::commands::stems_export::stem_factories;
use crate::filesystem::atomic_write;
use crate::security::{error::CommandError, path_guard::PathGuard};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExportSongRequest {
    pub plan: RenderPlan,
    #[serde(default)]
    pub suggested_name: Option<String>,
    #[serde(default)]
    pub credits: Option<String>,
    #[serde(default)]
    pub tags: SongTags,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportSongResult {
    pub path: String,
    pub frames: u64,
    pub bytes: u64,
    pub plugin_tracks: Vec<String>,
}

fn render_song_mp3(
    plan: &RenderPlan,
    factories: EngineFactories,
    tags: &SongTags,
    credits: Option<&str>,
) -> Result<(Vec<u8>, u64), String> {
    let mut covers = CoverCache::default();
    let cover = match tags.cover.as_deref() {
        Some(sha256) => Some(covers.get(sha256)?.clone()),
        None => None,
    };
    let mut renderer =
        OfflineRenderer::with_factories(plan, OfflineRenderOptions::SONG_EXPORT, factories)
            .map_err(|error| error.to_string())?;
    let mut encoder = Mp3Encoder::new()?;
    let summary = renderer
        .render_to_sink(&AtomicBool::new(false), &mut |samples| {
            encoder.write(samples).map_err(OfflineError::Io)
        })
        .map_err(|error| error.to_string())?;
    let bytes = tags.write(
        encoder.finish()?,
        TagContainer::Mp3,
        credits,
        cover.as_ref(),
    )?;
    Ok((bytes, summary.frames))
}

#[tauri::command(rename = "export.song")]
pub async fn export_song(
    app: tauri::AppHandle,
    guard: State<'_, Mutex<PathGuard>>,
    request: ExportSongRequest,
) -> Result<Option<ExportSongResult>, CommandError> {
    request.tags.validate().map_err(CommandError::service)?;
    let name = request
        .suggested_name
        .clone()
        .or_else(|| Some("song".into()));
    let picked = rfd::AsyncFileDialog::new()
        .add_filter("MP3 audio", &["mp3"])
        .set_file_name(safe_suggested_name(name, "mp3"))
        .save_file()
        .await;
    let Some(file) = picked else {
        return Ok(None);
    };
    let (resolved, content_root) = {
        let mut guard = guard
            .lock()
            .map_err(|_| CommandError::service("path guard lock is poisoned"))?;
        let resolved = guard.register_user_selected_file(file.path().to_path_buf())?;
        let content_root = crate::commands::content::resolve_content_root(&guard).ok();
        (resolved, content_root)
    };
    if !resolved
        .extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| extension.eq_ignore_ascii_case("mp3"))
    {
        return Err(CommandError::service("song export requires a .mp3 file"));
    }
    tauri::async_runtime::spawn_blocking(move || {
        crate::commands::export_progress::reporting(&app, || {
            if let Some(root) = content_root.as_deref() {
                verify_plan_packs(root, &request.plan).map_err(CommandError::service)?;
            }
            let credits = safe_credits(request.credits);
            let rendered = crate::background::run(crate::background::Priority::User, || {
                crate::plugin_host::retrying(|| {
                    render_song_mp3(
                        &request.plan,
                        stem_factories(content_root.clone()),
                        &request.tags,
                        credits.as_deref(),
                    )
                })
            });

            crate::memory::release_soon();

            let (bytes, frames) = rendered.map_err(CommandError::service)?;
            atomic_write(&resolved, &bytes)?;
            Ok(Some(ExportSongResult {
                path: resolved.to_string_lossy().into_owned(),
                frames,
                bytes: bytes.len() as u64,
                plugin_tracks: crate::plugin_host::plugin_tracks(&request.plan),
            }))
        })
    })
    .await
    .map_err(|error| CommandError::service(format!("song export worker failed: {error}")))?
}

#[cfg(test)]
#[path = "song_export_tests.rs"]
mod tests;

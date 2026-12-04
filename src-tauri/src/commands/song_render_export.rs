use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use nodaw_dsp::analysis::{loudness, true_peak_16x};
use nodaw_dsp::plan::RenderPlan;
use serde::Deserialize;
use tauri::State;

use crate::commands::export::{safe_credits, verify_plan_packs};
use crate::commands::format_export::AudioFormat;
use crate::commands::listen_cancel::ListenCancels;
use crate::commands::render_export::RenderExportResult;
use crate::commands::song_cover::CoverCache;
use crate::commands::song_tags::{SongTags, TagContainer};
use crate::commands::songs_export::render;
use crate::security::error::CommandError;
use crate::security::path_guard::PathGuard;

pub const MAX_SONG_ASSET_BYTES: usize = 16 * 1024 * 1024;
const MAX_OGG_SONG_FRAMES: u64 = 48_000 * 600;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RenderSongRequest {
    pub plan: RenderPlan,
    #[serde(default)]
    pub format: Option<String>,
    #[serde(default)]
    pub credits: Option<String>,
    #[serde(default)]
    pub tags: SongTags,
    #[serde(default)]
    pub cancel_id: Option<String>,
}

fn max_song_frames(format: AudioFormat) -> u64 {
    match format {
        AudioFormat::Wav16 => (MAX_SONG_ASSET_BYTES as u64 - 4_096) / 4,
        _ => MAX_OGG_SONG_FRAMES,
    }
}

pub fn render_song_asset(
    request: &RenderSongRequest,
    format: AudioFormat,
    content_root: Option<&std::path::Path>,
    cancel: &std::sync::atomic::AtomicBool,
) -> Result<RenderExportResult, String> {
    if format != AudioFormat::Ogg && format != AudioFormat::Wav16 {
        return Err("a song renders as ogg or wav16".into());
    }

    request.tags.validate()?;

    let limit = max_song_frames(format);

    if request.plan.duration_frames > limit {
        return Err(format!(
            "the song lasts {} s, above the {} s a {} song may last under the {} MiB cap; use ogg",
            request.plan.duration_frames / 48_000,
            limit / 48_000,
            format.id(),
            MAX_SONG_ASSET_BYTES / (1024 * 1024)
        ));
    }

    if let Some(root) = content_root {
        verify_plan_packs(root, &request.plan)?;
    }

    let samples = render(&request.plan, content_root, cancel)?;
    let mut covers = CoverCache::default();
    let cover = match request.tags.cover.as_deref() {
        Some(sha256) => Some(covers.get(sha256)?),
        None => None,
    };
    let container = if format == AudioFormat::Ogg {
        TagContainer::Ogg
    } else {
        TagContainer::Wav
    };
    let bytes = request.tags.write(
        format.encode(&samples, 48_000, None, None)?,
        container,
        safe_credits(request.credits.clone()).as_deref(),
        cover,
    )?;

    if bytes.len() > MAX_SONG_ASSET_BYTES {
        return Err(format!(
            "the rendered song is {} MiB, above the {} MiB limit",
            bytes.len() / (1024 * 1024),
            MAX_SONG_ASSET_BYTES / (1024 * 1024)
        ));
    }

    let decoded = format.decoded(&samples, &bytes)?;
    let metrics = loudness::measure(&decoded, 48_000.0);

    Ok(RenderExportResult {
        format: format.id().into(),
        mime_type: if format == AudioFormat::Ogg {
            "audio/ogg"
        } else {
            "audio/wav"
        }
        .into(),
        data_base64: STANDARD.encode(&bytes),
        bytes: bytes.len() as u32,
        frames: (samples.len() / 2) as u64,
        integrated_lufs: metrics.integrated_lufs,
        true_peak_db: loudness::linear_to_db(true_peak_16x(&decoded, 2)),
        steady_state: false,
        policy: "song".into(),
    })
}

#[tauri::command(rename = "export.render_song")]
pub async fn export_render_song(
    guard: State<'_, Mutex<PathGuard>>,
    cancels: State<'_, ListenCancels>,
    request: RenderSongRequest,
) -> Result<RenderExportResult, CommandError> {
    let format = AudioFormat::parse(Some(request.format.as_deref().unwrap_or("ogg")))
        .map_err(CommandError::service)?;
    let content_root = {
        let guard = guard
            .lock()
            .map_err(|_| CommandError::service("path guard lock is poisoned"))?;

        crate::commands::content::resolve_content_root(&guard).ok()
    };

    let cancel_id = request.cancel_id.clone();
    let cancel = cancel_id
        .as_deref()
        .map_or_else(|| Arc::new(AtomicBool::new(false)), |id| cancels.start(id));
    let rendered = tauri::async_runtime::spawn_blocking(move || {
        let rendered = crate::background::run(crate::background::Priority::User, || {
            render_song_asset(&request, format, content_root.as_deref(), &cancel)
        });

        crate::memory::release_soon();

        rendered
    })
    .await;

    if let Some(id) = cancel_id {
        cancels.finish(&id);
    }

    rendered
        .map_err(|error| CommandError::service(format!("song render worker failed: {error}")))?
        .map_err(CommandError::service)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_whole_song_comes_back_as_ogg_a_cancelled_one_stops_and_a_long_wav_is_refused_before_rendering(
    ) {
        let plan = nodaw_dsp::testing::fixture_plan();
        let request = RenderSongRequest {
            plan: plan.clone(),
            format: None,
            credits: None,
            tags: SongTags::default(),
            cancel_id: None,
        };
        let rendered =
            render_song_asset(&request, AudioFormat::Ogg, None, &AtomicBool::new(false)).unwrap();

        assert_eq!(
            (
                rendered.format.as_str(),
                rendered.mime_type.as_str(),
                rendered.policy.as_str()
            ),
            ("ogg", "audio/ogg", "song")
        );
        assert!(rendered.frames >= plan.duration_frames && rendered.bytes > 0);

        assert!(
            render_song_asset(&request, AudioFormat::Ogg, None, &AtomicBool::new(true)).is_err()
        );

        let mut long = request;

        long.plan.duration_frames = 48_000 * 200;

        assert!(
            render_song_asset(&long, AudioFormat::Wav16, None, &AtomicBool::new(false))
                .unwrap_err()
                .contains("use ogg")
        );
    }
}

use std::sync::Mutex;

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use nodaw_dsp::analysis::{loudness, true_peak_16x};
use nodaw_dsp::plan::RenderPlan;
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::commands::export::{render_loop_file, verify_plan_packs, ExportLoopRequest};
use crate::commands::format_export::AudioFormat;
use crate::commands::stems_export::stem_factories;
use crate::security::error::CommandError;
use crate::security::path_guard::PathGuard;

pub const MAX_RENDER_BYTES: usize = 4 * 1024 * 1024;
const RENDER_FORMATS: [AudioFormat; 2] = [AudioFormat::Wav16, AudioFormat::Ogg];

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RenderExportRequest {
    pub plan: RenderPlan,
    pub from_frame: u64,
    pub period_frames: u64,
    #[serde(default)]
    pub format: Option<String>,
    #[serde(default)]
    pub target_lufs: Option<f32>,
    #[serde(default)]
    pub credits: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderExportResult {
    pub format: String,
    pub mime_type: String,
    pub data_base64: String,
    pub bytes: u32,
    pub frames: u64,
    pub integrated_lufs: Option<f32>,
    pub true_peak_db: Option<f32>,
    pub steady_state: bool,
    pub policy: String,
}

pub fn max_period_frames(format: AudioFormat) -> u64 {
    match format {
        AudioFormat::Wav16 => (MAX_RENDER_BYTES as u64 - 4_096) / 4,
        _ => 48_000 * 120,
    }
}

pub fn render_export(
    request: &RenderExportRequest,
    format: AudioFormat,
    content_root: Option<std::path::PathBuf>,
) -> Result<RenderExportResult, String> {
    if !RENDER_FORMATS.contains(&format) {
        return Err("export renders wav16 or ogg (loop metadata included)".into());
    }

    if let Some(root) = content_root.as_deref() {
        verify_plan_packs(root, &request.plan)?;
    }

    let period_limit = max_period_frames(format);

    if request.period_frames == 0 || request.period_frames > period_limit {
        return Err(format!(
            "the requested loop is {} frames, above the {period_limit}-frame limit for {} under the {} MiB cap; use Ogg or a shorter section",
            request.period_frames,
            format.id(),
            MAX_RENDER_BYTES / (1024 * 1024)
        ));
    }

    let loop_request = ExportLoopRequest {
        plan: request.plan.clone(),
        from_frame: request.from_frame,
        period_frames: request.period_frames,
        warmup_periods: None,
        max_periods: None,
        suggested_name: None,
        format: Some(format.id().into()),
        target_lufs: request.target_lufs,
        credits: request.credits.clone(),
    };
    let (bytes, exported, _) =
        render_loop_file(&loop_request, format, stem_factories(content_root))?;

    if bytes.len() > MAX_RENDER_BYTES {
        return Err(format!(
            "the rendered asset is {} MiB, above the {} MiB export limit; use Ogg or a shorter loop",
            bytes.len() / (1024 * 1024),
            MAX_RENDER_BYTES / (1024 * 1024)
        ));
    }

    let decoded = format.decoded(&exported.samples, &bytes)?;
    let metrics = loudness::measure(&decoded, 48_000.0);
    let mime_type = match format {
        AudioFormat::Ogg => "audio/ogg",
        _ => "audio/wav",
    };

    Ok(RenderExportResult {
        format: format.id().into(),
        mime_type: mime_type.into(),
        data_base64: STANDARD.encode(&bytes),
        bytes: bytes.len() as u32,
        frames: (exported.samples.len() / 2) as u64,
        integrated_lufs: metrics.integrated_lufs,
        true_peak_db: loudness::linear_to_db(true_peak_16x(&decoded, 2)),
        steady_state: exported.steady_state,
        policy: match exported.policy {
            nodaw_dsp::export::LoopPolicy::SteadyState => "steady-state".into(),
            nodaw_dsp::export::LoopPolicy::Crossfade => "crossfade".into(),
        },
    })
}

#[tauri::command(rename = "export.render")]
pub async fn export_render(
    guard: State<'_, Mutex<PathGuard>>,
    request: RenderExportRequest,
) -> Result<RenderExportResult, CommandError> {
    let format = AudioFormat::parse(request.format.as_deref()).map_err(CommandError::service)?;
    let content_root = {
        let guard = guard
            .lock()
            .map_err(|_| CommandError::service("path guard lock is poisoned"))?;

        crate::commands::content::resolve_content_root(&guard).ok()
    };
    let result =
        tauri::async_runtime::spawn_blocking(move || render_export(&request, format, content_root))
            .await
            .map_err(|error| CommandError::service(format!("render worker failed: {error}")))?
            .map_err(CommandError::service)?;

    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request() -> RenderExportRequest {
        RenderExportRequest {
            plan: nodaw_dsp::testing::fixture_plan(),
            from_frame: 0,
            period_frames: 24_000,
            format: Some("ogg".into()),
            target_lufs: Some(-14.0),
            credits: None,
        }
    }

    #[test]
    fn renders_an_ogg_asset_within_the_size_limit() {
        let result = render_export(&request(), AudioFormat::Ogg, None).expect("render");

        assert_eq!(result.format, "ogg");
        assert_eq!(result.mime_type, "audio/ogg");
        assert!(!result.data_base64.is_empty());
        assert!(result.bytes as usize <= MAX_RENDER_BYTES);
        assert!(result.integrated_lufs.is_some(), "decoded Ogg is silent");
        assert!(result.true_peak_db.is_some());
    }

    #[test]
    fn rejects_formats_an_mcp_client_cannot_receive() {
        let error = render_export(&request(), AudioFormat::Flac, None).expect_err("flac");

        assert!(error.contains("wav16 or ogg"), "{error}");
    }

    #[test]
    fn rejects_an_over_long_wav_before_rendering() {
        let mut request = request();

        request.period_frames = max_period_frames(AudioFormat::Wav16) + 1;

        let error = render_export(&request, AudioFormat::Wav16, None).expect_err("too long");

        assert!(error.contains("above the"), "{error}");
        assert!(error.contains("wav16"), "{error}");
    }

    #[test]
    fn verifies_pinned_packs_before_rendering() {
        let root = std::env::temp_dir().join(format!("nodaw-render-packs-{}", std::process::id()));

        let _ = std::fs::remove_dir_all(&root);

        let hash = crate::commands::export::test_support::pack_fixture(&root);
        let mut request = request();

        request.plan.dependencies = vec![dependency(&hash)];

        assert!(render_export(&request, AudioFormat::Ogg, Some(root.clone())).is_ok());

        request.plan.dependencies = vec![dependency("deadbeef")];

        let error =
            render_export(&request, AudioFormat::Ogg, Some(root.clone())).expect_err("repinned");

        assert!(error.contains("pinned"), "{error}");

        let _ = std::fs::remove_dir_all(&root);
    }

    fn dependency(hash: &str) -> nodaw_dsp::plan::DependencyRef {
        nodaw_dsp::plan::DependencyRef {
            id: "pack-a".into(),
            version: "1.0.0".into(),
            hash: Some(hash.into()),
        }
    }
}

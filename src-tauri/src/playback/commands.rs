use std::sync::Arc;

use serde::Deserialize;
use tauri::{Emitter, State};

use nodaw_dsp::plan::{PlanDiff, RenderPlan};

use super::control::{AudioDeviceInfo, PlaybackService, PlaybackStatus};

pub const TELEMETRY_EVENT: &str = "nodaw://engine-telemetry";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LoadPlanRequest {
    pub plan: RenderPlan,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ApplyDiffRequest {
    pub diff: PlanDiff,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ApplyDiffsRequest {
    pub diffs: Vec<PlanDiff>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SeekRequest {
    pub frame: u64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LoopRequest {
    pub start: Option<u64>,
    pub end: Option<u64>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BufferRequest {
    pub frames: u32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DeviceRequest {
    pub device_id: Option<String>,
}

#[tauri::command(rename = "playback.status")]
pub fn playback_status(state: State<'_, Arc<PlaybackService>>) -> PlaybackStatus {
    state.status()
}

#[tauri::command(rename = "playback.load_plan", async)]
pub fn playback_load_plan(
    state: State<'_, Arc<PlaybackService>>,
    request: LoadPlanRequest,
) -> Result<(), String> {
    state.load_plan(request.plan)
}

#[tauri::command(rename = "playback.apply_diff", async)]
pub fn playback_apply_diff(
    state: State<'_, Arc<PlaybackService>>,
    request: ApplyDiffRequest,
) -> Result<(), String> {
    state.apply_diff(request.diff)
}

#[tauri::command(rename = "playback.apply_diffs", async)]
pub fn playback_apply_diffs(
    state: State<'_, Arc<PlaybackService>>,
    request: ApplyDiffsRequest,
) -> Result<(), String> {
    state.apply_diffs(request.diffs)
}

#[tauri::command(rename = "playback.play")]
pub fn playback_play(state: State<'_, Arc<PlaybackService>>) -> Result<(), String> {
    state.play()
}

#[tauri::command(rename = "playback.pause")]
pub fn playback_pause(state: State<'_, Arc<PlaybackService>>) -> Result<(), String> {
    state.pause()
}

#[tauri::command(rename = "playback.stop")]
pub fn playback_stop(state: State<'_, Arc<PlaybackService>>) -> Result<(), String> {
    state.stop()
}

#[tauri::command(rename = "playback.seek")]
pub fn playback_seek(
    state: State<'_, Arc<PlaybackService>>,
    request: SeekRequest,
) -> Result<(), String> {
    state.seek(request.frame)
}

#[tauri::command(rename = "playback.set_loop")]
pub fn playback_set_loop(
    state: State<'_, Arc<PlaybackService>>,
    request: LoopRequest,
) -> Result<(), String> {
    let range = match (request.start, request.end) {
        (Some(start), Some(end)) => Some((start, end)),
        _ => None,
    };

    state.set_loop(range)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviewNoteRequest {
    pub track: String,
    pub pitch: u8,
    pub velocity: u8,
    pub id: u32,
    pub on: bool,
}

#[tauri::command(rename = "playback.preview_note")]
pub fn playback_preview_note(
    state: State<'_, Arc<PlaybackService>>,
    request: PreviewNoteRequest,
) -> Result<(), String> {
    state.preview_note(
        &request.track,
        request.pitch,
        request.velocity,
        request.id,
        request.on,
    )
}

#[tauri::command(rename = "playback.set_buffer", async)]
pub fn playback_set_buffer(
    state: State<'_, Arc<PlaybackService>>,
    request: BufferRequest,
) -> Result<(), String> {
    state.set_buffer_frames(request.frames)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct QualityRequest {
    pub quality: String,
}

#[tauri::command(rename = "playback.set_quality", async)]
pub fn playback_set_quality(
    state: State<'_, Arc<PlaybackService>>,
    request: QualityRequest,
) -> Result<(), String> {
    match request.quality.as_str() {
        "high" | "balanced" => state.set_light_quality(false),
        "light" => state.set_light_quality(true),
        other => return Err(format!("unknown playback quality `{other}`")),
    }

    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SpectrumTapRequest {
    pub tap: Option<SpectrumTapTarget>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SpectrumTapTarget {
    pub track: u16,
    pub insert: u16,
}

#[tauri::command(rename = "playback.set_spectrum_tap", async)]
pub fn playback_set_spectrum_tap(
    state: State<'_, Arc<PlaybackService>>,
    request: SpectrumTapRequest,
) {
    state.set_spectrum_tap(request.tap.map(|tap| (tap.track, tap.insert)));
}

#[tauri::command(rename = "playback.list_devices", async)]
pub fn playback_list_devices() -> Vec<AudioDeviceInfo> {
    PlaybackService::list_devices()
}

#[tauri::command(rename = "playback.set_device", async)]
pub fn playback_set_device(
    state: State<'_, Arc<PlaybackService>>,
    request: DeviceRequest,
) -> Result<(), String> {
    state.set_device(request.device_id)
}

pub fn create_service(app: &tauri::AppHandle) -> Arc<PlaybackService> {
    let service = Arc::new(PlaybackService::new());

    if let Some(root) = crate::commands::content::app_content_root(app) {
        service.set_content_root(root);
    }

    let handle = app.clone();

    service.set_emitter(Arc::new(move |snapshot| {
        let _ = handle.emit(TELEMETRY_EVENT, &snapshot);
    }));
    service.start();

    service
}

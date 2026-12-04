use serde::Serialize;
use tauri::{Emitter, State};

use crate::models::{GeneratedSfx, ModelServices, SfxGenerationRequest};
use crate::security::error::CommandError;

pub const SFX_PROGRESS_EVENT: &str = "models://sfx-progress";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct SfxProgress {
    done: u64,
    total: u64,
}

#[tauri::command(rename = "models.generate_sfx")]
pub async fn models_generate_sfx(
    app: tauri::AppHandle,
    request: SfxGenerationRequest,
) -> Result<GeneratedSfx, CommandError> {
    use tauri::Manager;

    let root = crate::commands::content::app_content_root(&app)
        .ok_or_else(|| CommandError::service("the content directory is unavailable"))?;
    let worker = app.clone();

    tauri::async_runtime::spawn_blocking(move || {
        let services = worker.state::<ModelServices>();
        let mut progress = |done: u64, total: u64| {
            let _ = worker.emit(SFX_PROGRESS_EVENT, SfxProgress { done, total });
        };

        services.generate_sfx(&root, &request, &mut progress)
    })
    .await
    .map_err(|error| CommandError::service(format!("generation worker failed: {error}")))?
    .map_err(CommandError::service)
}

#[tauri::command(rename = "models.cancel_generate_sfx")]
pub fn models_cancel_generate_sfx(services: State<'_, ModelServices>) -> bool {
    services.cancel_sfx()
}

use crate::render::{render_internal_image, InternalImageRequest, InternalImageResult};
use crate::security::error::CommandError;
#[tauri::command(rename = "analysis.render_internal_image")]
pub async fn analysis_render_internal_image(
    request: InternalImageRequest,
) -> Result<InternalImageResult, CommandError> {
    tauri::async_runtime::spawn_blocking(move || render_internal_image(&request))
        .await
        .map_err(|e| CommandError::service(format!("image worker failed: {e}")))?
        .map_err(CommandError::from)
}

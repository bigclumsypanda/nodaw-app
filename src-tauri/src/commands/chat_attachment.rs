use std::{
    path::{Path, PathBuf},
    sync::Mutex,
};

use base64::{engine::general_purpose::STANDARD as BASE64_STANDARD, Engine as _};
use serde::Serialize;
use tauri::State;

use crate::filesystem::read_binary_file;
use crate::security::error::CommandError;
use crate::security::path_guard::PathGuard;

fn lock_error(_: std::sync::PoisonError<std::sync::MutexGuard<'_, PathGuard>>) -> CommandError {
    CommandError::service("path guard lock is poisoned")
}

const MAX_CHAT_ATTACHMENT_BYTES: u64 = crate::format::MAX_WORKSPACE_FILE_BYTES as u64;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatAttachmentFile {
    name: String,
    data_base64: String,
}

fn supported(path: &Path) -> bool {
    path.file_name()
        .and_then(|value| value.to_str())
        .and_then(crate::format::workspace_files::type_for_name)
        .is_some()
}

fn read_attachment(path: &Path) -> Result<ChatAttachmentFile, CommandError> {
    if !path.is_file() || !supported(path) {
        return Err(CommandError::service(
            "chat attachment must be an existing supported file",
        ));
    }

    let (bytes, _) =
        read_binary_file(path, Some(MAX_CHAT_ATTACHMENT_BYTES)).map_err(CommandError::from)?;
    let name = path
        .file_name()
        .map(|value| value.to_string_lossy().into_owned())
        .unwrap_or_default();

    Ok(ChatAttachmentFile {
        name,
        data_base64: BASE64_STANDARD.encode(bytes),
    })
}

#[tauri::command(rename = "chat_attachment.pick")]
pub async fn chat_attachment_pick(
    guard: State<'_, Mutex<PathGuard>>,
) -> Result<Option<Vec<ChatAttachmentFile>>, CommandError> {
    let picked = rfd::AsyncFileDialog::new()
        .add_filter(
            "Images and documents",
            &crate::format::workspace_files::picker_extensions(),
        )
        .pick_files()
        .await;

    let Some(files) = picked else {
        return Ok(None);
    };

    let paths: Vec<PathBuf> = {
        let mut guard = guard.lock().map_err(lock_error)?;
        files
            .into_iter()
            .map(|file| guard.register_user_selected_file(file.path().to_path_buf()))
            .collect::<Result<_, _>>()?
    };
    paths
        .iter()
        .map(|path| read_attachment(path))
        .collect::<Result<Vec<_>, _>>()
        .map(Some)
}

#[cfg(test)]
mod tests {
    use super::supported;
    use std::path::Path;

    #[test]
    fn supports_only_chat_image_and_document_extensions() {
        assert!(supported(Path::new("analysis.PDF")));
        assert!(supported(Path::new("sketch.jpeg")));
        assert!(!supported(Path::new("script.js")));
        assert!(!supported(Path::new("project.nodaw")));
    }
}

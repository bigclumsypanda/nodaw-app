use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{Emitter, State};

use crate::commands::content::{resolve_content_root, ContentProgress, CONTENT_PROGRESS_EVENT};
use crate::commands::workspace_files::DroppedPaths;
use crate::content::library::import::{cancel_import, import};
use crate::content::library::relocate::relocate;
use crate::content::{ContentPackSummary, ContentStore};
use crate::security::error::CommandError;
use crate::security::path_guard::{PathGuard, ScopeKind};

const IMPORT_PROGRESS_ID: &str = "user-library";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PickLibraryRequest {
    pub kind: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AddLibraryRequest {
    pub source: String,
    #[serde(default)]
    pub assistant: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LocateLibraryRequest {
    pub id: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AddedLibrary {
    pub pack: ContentPackSummary,
    pub notes: Vec<String>,
}

fn lock_error(_: std::sync::PoisonError<std::sync::MutexGuard<'_, PathGuard>>) -> CommandError {
    CommandError::service("path guard lock is poisoned")
}

#[tauri::command(rename = "content.pick_library")]
pub async fn content_pick_library(
    guard: State<'_, Mutex<PathGuard>>,
    request: PickLibraryRequest,
) -> Result<Option<String>, CommandError> {
    let dialog = rfd::AsyncFileDialog::new().set_title("Add a sample library");
    let picked = if request.kind == "file" {
        dialog
            .add_filter(
                "Sample libraries",
                &[
                    "sfz",
                    "sf2",
                    "dspreset",
                    "dslibrary",
                    "multisample",
                    "zip",
                    "dsproduct",
                    "xml",
                ],
            )
            .pick_file()
            .await
    } else {
        dialog.pick_folder().await
    };
    let Some(picked) = picked else {
        return Ok(None);
    };
    let mut guard = guard.lock().map_err(lock_error)?;
    let resolved = if request.kind == "file" {
        guard.register_user_selected_file(picked.path().to_path_buf())?
    } else {
        guard.register_user_selected_directory(picked.path().to_path_buf())?
    };

    Ok(Some(resolved.to_string_lossy().into_owned()))
}

#[tauri::command(rename = "content.add_library")]
pub async fn content_add_library(
    app: tauri::AppHandle,
    guard: State<'_, Mutex<PathGuard>>,
    dropped: State<'_, DroppedPaths>,
    request: AddLibraryRequest,
) -> Result<AddedLibrary, CommandError> {
    let (source, boundary, root) = {
        let mut guard = guard.lock().map_err(lock_error)?;
        let (source, boundary) = {
            let source = if request.assistant {
                guard.register_named(&request.source)?
            } else {
                match guard.authorize(
                    &request.source,
                    "content.add_library",
                    &[
                        ScopeKind::UserSelectedDirectory,
                        ScopeKind::UserSelectedFile,
                    ],
                ) {
                    Ok(source) => source,
                    Err(error) => {
                        let dropped = dropped
                            .held(std::slice::from_ref(&request.source))
                            .into_iter()
                            .next()
                            .ok_or(error)?;

                        if dropped.is_dir() {
                            guard.register_user_selected_directory(dropped)?
                        } else {
                            guard.register_user_selected_file(dropped)?
                        }
                    }
                }
            };

            // Only what the user picked or dropped is read: the folder, or a file's own folder.
            let boundary = if source.is_dir() {
                source.clone()
            } else {
                source
                    .parent()
                    .ok_or_else(|| CommandError::service("the library has no folder"))?
                    .to_path_buf()
            };

            (source, boundary)
        };

        (source, boundary, resolve_content_root(&guard)?)
    };
    tauri::async_runtime::spawn_blocking(move || {
        let emitter = app.clone();
        let progress = move |done: usize, total: usize| {
            let _ = emitter.emit(
                CONTENT_PROGRESS_EVENT,
                ContentProgress {
                    id: IMPORT_PROGRESS_ID.into(),
                    phase: "import".into(),
                    done: done as u64,
                    total: total as u64,
                },
            );
        };
        let imported =
            import(&root, &source, &boundary, &progress).map_err(CommandError::service)?;
        let pack = ContentStore::new(root)
            .summary(&imported.id)
            .map_err(CommandError::service)?;

        Ok(AddedLibrary {
            pack,
            notes: imported.notes,
        })
    })
    .await
    .map_err(|error| CommandError::service(format!("library worker failed: {error}")))?
}

#[tauri::command(rename = "content.cancel_library_import")]
pub fn content_cancel_library_import() {
    cancel_import();
}

#[tauri::command(rename = "content.locate_library")]
pub async fn content_locate_library(
    guard: State<'_, Mutex<PathGuard>>,
    request: LocateLibraryRequest,
) -> Result<Option<ContentPackSummary>, CommandError> {
    let Some(folder) = rfd::AsyncFileDialog::new()
        .set_title("Where is this library now?")
        .pick_folder()
        .await
    else {
        return Ok(None);
    };
    let (folder, root) = {
        let mut guard = guard.lock().map_err(lock_error)?;
        let folder = guard.register_user_selected_directory(folder.path().to_path_buf())?;

        (folder, resolve_content_root(&guard)?)
    };

    tauri::async_runtime::spawn_blocking(move || {
        let store = ContentStore::new(root);
        let pack = store
            .pack_directory(&request.id)
            .map_err(CommandError::service)?;

        relocate(&pack, &folder).map_err(CommandError::service)?;

        store
            .summary(&request.id)
            .map(Some)
            .map_err(CommandError::service)
    })
    .await
    .map_err(|error| CommandError::service(format!("library worker failed: {error}")))?
}

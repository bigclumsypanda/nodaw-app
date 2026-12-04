use std::path::PathBuf;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::State;

use crate::filesystem::atomic_write;
use crate::persistence::document_store::DocumentStoreError;
use crate::persistence::project_store::{
    open_project_file_with, save_project_file, OpenedProject, SaveProjectRequest, SavedProject,
};
use crate::security::error::CommandError;
use crate::security::path_guard::{PathGuard, ScopeKind};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PickedPath {
    pub path: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenRequest {
    pub path: String,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PickSaveRequest {
    pub suggested_name: Option<String>,
}

fn lock_error(_: std::sync::PoisonError<std::sync::MutexGuard<'_, PathGuard>>) -> CommandError {
    CommandError::service("path guard lock is poisoned")
}

fn store_lock_error(
    _: std::sync::PoisonError<std::sync::MutexGuard<'_, PathGuard>>,
) -> DocumentStoreError {
    DocumentStoreError::service("path guard lock is poisoned")
}

fn project_file_scopes() -> &'static [ScopeKind] {
    &[
        ScopeKind::UserSelectedFile,
        ScopeKind::UserSelectedDirectory,
    ]
}

#[tauri::command(rename = "project_file.pick_open")]
pub async fn project_file_pick_open(
    guard: State<'_, Mutex<PathGuard>>,
) -> Result<Option<PickedPath>, CommandError> {
    let picked = rfd::AsyncFileDialog::new()
        .add_filter("NoDAW project", &["nodaw"])
        .pick_file()
        .await;

    let Some(file) = picked else {
        return Ok(None);
    };

    let resolved = {
        let mut guard = guard.lock().map_err(lock_error)?;
        let resolved = guard.register_user_selected_file(file.path().to_path_buf())?;

        guard.record_known_projects([resolved.clone()]);
        resolved
    };
    Ok(Some(PickedPath {
        path: resolved.to_string_lossy().into_owned(),
    }))
}

// Native save dialogs do not reliably append the filter's extension; without it the file cannot be reopened.
fn ensure_extension(path: PathBuf, extension: &str) -> PathBuf {
    let already_has_extension = path
        .extension()
        .and_then(|value| value.to_str())
        .is_some_and(|value| value.eq_ignore_ascii_case(extension));
    if already_has_extension {
        return path;
    }
    let mut file_name = path
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default();
    file_name.push('.');
    file_name.push_str(extension);
    path.with_file_name(file_name)
}

fn ensure_suggested_name(name: String, extension: &str) -> String {
    let suffix = format!(".{}", extension.to_ascii_lowercase());
    if name.to_ascii_lowercase().ends_with(&suffix) {
        name
    } else {
        format!("{name}.{extension}")
    }
}

#[tauri::command(rename = "project_file.pick_save")]
pub async fn project_file_pick_save(
    guard: State<'_, Mutex<PathGuard>>,
    request: Option<PickSaveRequest>,
) -> Result<Option<PickedPath>, CommandError> {
    let mut dialog = rfd::AsyncFileDialog::new().add_filter("NoDAW project", &["nodaw"]);
    if let Some(request) = request {
        if let Some(name) = request.suggested_name {
            dialog = dialog.set_file_name(ensure_suggested_name(name, "nodaw"));
        }
    }

    let picked = dialog.save_file().await;
    let Some(file) = picked else {
        return Ok(None);
    };

    let resolved = {
        let mut guard = guard.lock().map_err(lock_error)?;
        guard.register_user_selected_file(ensure_extension(file.path().to_path_buf(), "nodaw"))?
    };
    Ok(Some(PickedPath {
        path: resolved.to_string_lossy().into_owned(),
    }))
}

#[tauri::command(rename = "project_file.open")]
pub async fn project_file_open(
    guard: State<'_, Mutex<PathGuard>>,
    request: OpenRequest,
) -> Result<OpenedProject, DocumentStoreError> {
    let resolved = {
        let guard = guard.lock().map_err(store_lock_error)?;
        guard.authorize(&request.path, "project_file.open", project_file_scopes())?
    };

    tauri::async_runtime::spawn_blocking(move || {
        open_project_file_with(
            &resolved,
            crate::plugin_host::plugins().frozen.as_ref(),
            crate::persistence::workspace_files::workspace_file_store().as_ref(),
        )
    })
    .await
    .map_err(|error| DocumentStoreError::service(format!("project open worker failed: {error}")))?
}

#[tauri::command(rename = "project_file.save", async)]
pub fn project_file_save(
    guard: State<'_, Mutex<PathGuard>>,
    request: SaveProjectRequest,
) -> Result<SavedProject, DocumentStoreError> {
    let resolved = guard.lock().map_err(store_lock_error)?.authorize(
        &request.path,
        "project_file.save",
        project_file_scopes(),
    )?;

    let saved = save_project_file(
        &resolved,
        &request,
        &atomic_write,
        crate::plugin_host::plugins().frozen.as_ref(),
        crate::persistence::workspace_files::workspace_file_store().as_ref(),
    )?;

    if let Ok(guard) = guard.lock() {
        guard.record_known_projects([resolved]);
    }

    Ok(saved)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AssistantProjectRequest {
    pub path: String,
    pub purpose: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AssistantProjectPath {
    pub path: String,
    pub exists: bool,
}

#[tauri::command(rename = "project_file.grant_assistant")]
pub fn project_file_grant_assistant(
    guard: State<'_, Mutex<PathGuard>>,
    request: AssistantProjectRequest,
) -> Result<AssistantProjectPath, CommandError> {
    let opening = match request.purpose.as_str() {
        "open" => true,
        "save" => false,
        other => {
            return Err(CommandError::service(format!(
                "unknown purpose `{other}`; use open or save"
            )))
        }
    };
    let named = PathBuf::from(&request.path);
    let named = if opening {
        named
    } else {
        ensure_extension(named, "nodaw")
    };
    let is_project = named
        .extension()
        .and_then(|value| value.to_str())
        .is_some_and(|value| value.eq_ignore_ascii_case("nodaw"));

    if !is_project {
        return Err(CommandError::service("a project file ends in .nodaw"));
    }

    if !opening {
        if let Some(parent) = named.parent().filter(|parent| parent.is_absolute()) {
            crate::filesystem::ensure_directory(parent).map_err(|error| {
                CommandError::service(format!("cannot create {}: {error}", parent.display()))
            })?;
        }
    }

    let mut guard = guard.lock().map_err(lock_error)?;
    let registered = guard.register_named(&named.to_string_lossy())?;
    let exists = registered.is_file();

    if opening && !exists {
        return Err(CommandError::service(format!(
            "no project file at {}",
            registered.display()
        )));
    }

    if opening {
        guard.record_known_projects([registered.clone()]);
    }

    Ok(AssistantProjectPath {
        path: registered.to_string_lossy().into_owned(),
        exists,
    })
}

#[tauri::command(rename = "project_file.register_known")]
pub fn project_file_register_known(
    guard: State<'_, Mutex<PathGuard>>,
    request: OpenRequest,
) -> Result<(), CommandError> {
    guard
        .lock()
        .map_err(lock_error)?
        .register_known_project(PathBuf::from(request.path))?;
    Ok(())
}

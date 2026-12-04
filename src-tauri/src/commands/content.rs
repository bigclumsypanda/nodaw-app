use std::path::PathBuf;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{Emitter, State};

use crate::content::{ContentPackSummary, ContentStore, ContentVerifyResult};
use crate::security::error::CommandError;
use crate::security::path_guard::{PathGuard, ScopeKind};

pub const CONTENT_PROGRESS_EVENT: &str = "content://progress";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ContentProgress {
    pub id: String,
    pub phase: String,
    pub done: u64,
    pub total: u64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ContentInstallRequest {
    pub source: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ContentPackRequest {
    pub id: String,
}

fn lock_error(_: std::sync::PoisonError<std::sync::MutexGuard<'_, PathGuard>>) -> CommandError {
    CommandError::service("path guard lock is poisoned")
}

pub fn resolve_content_root(guard: &PathGuard) -> Result<PathBuf, CommandError> {
    if let Some(value) = std::env::var_os("NODAW_CONTENT_DIR") {
        if !value.is_empty() {
            return Ok(PathBuf::from(value));
        }
    }

    guard.authorize_app_relative("content", "content.root", ScopeKind::AppData)
}

pub fn app_content_root(app: &tauri::AppHandle) -> Option<PathBuf> {
    use tauri::Manager;

    if let Some(value) = std::env::var_os("NODAW_CONTENT_DIR") {
        if !value.is_empty() {
            return Some(PathBuf::from(value));
        }
    }

    app.path()
        .app_data_dir()
        .ok()
        .map(|dir| dir.join("content"))
}

#[tauri::command(rename = "content.root")]
pub fn content_root(guard: State<'_, Mutex<PathGuard>>) -> Result<String, CommandError> {
    let guard = guard.lock().map_err(lock_error)?;

    Ok(resolve_content_root(&guard)?.to_string_lossy().into_owned())
}

#[tauri::command(rename = "content.list", async)]
pub fn content_list(
    guard: State<'_, Mutex<PathGuard>>,
) -> Result<Vec<ContentPackSummary>, CommandError> {
    let root = resolve_content_root(&*guard.lock().map_err(lock_error)?)?;

    ContentStore::new(root)
        .list()
        .map_err(CommandError::service)
}

#[tauri::command(rename = "content.pick_source")]
pub async fn content_pick_source(
    guard: State<'_, Mutex<PathGuard>>,
) -> Result<Option<String>, CommandError> {
    let picked = rfd::AsyncFileDialog::new()
        .set_title("Install a content pack")
        .pick_folder()
        .await;

    let Some(folder) = picked else {
        return Ok(None);
    };

    let resolved = {
        let mut guard = guard.lock().map_err(lock_error)?;

        guard.register_user_selected_directory(folder.path().to_path_buf())?
    };

    Ok(Some(resolved.to_string_lossy().into_owned()))
}

#[tauri::command(rename = "content.install")]
pub async fn content_install(
    app: tauri::AppHandle,
    guard: State<'_, Mutex<PathGuard>>,
    request: ContentInstallRequest,
) -> Result<ContentPackSummary, CommandError> {
    let (source, root) = {
        let guard = guard.lock().map_err(lock_error)?;
        let source = guard.authorize(
            &request.source,
            "content.install",
            &[ScopeKind::UserSelectedDirectory],
        )?;

        (source, resolve_content_root(&guard)?)
    };

    tauri::async_runtime::spawn_blocking(move || {
        let store = ContentStore::new(root);
        let manifest = store
            .validate_source(&source)
            .map_err(CommandError::service)?;
        let id = manifest.id.clone();
        let emitter = app.clone();
        let mut progress = |done: usize, total: usize| {
            let _ = emitter.emit(
                CONTENT_PROGRESS_EVENT,
                ContentProgress {
                    id: id.clone(),
                    phase: "install".into(),
                    done: done as u64,
                    total: total as u64,
                },
            );
        };

        store
            .install_with_progress(&source, &mut progress)
            .map_err(CommandError::service)
    })
    .await
    .map_err(|error| CommandError::service(format!("content worker failed: {error}")))?
}

#[tauri::command(rename = "content.remove")]
pub async fn content_remove(
    guard: State<'_, Mutex<PathGuard>>,
    models: State<'_, crate::models::ModelServices>,
    request: ContentPackRequest,
) -> Result<(), CommandError> {
    // A loaded model keeps its runtime mapped; release it before the files are removed.
    models.forget();

    let root = {
        let guard = guard.lock().map_err(lock_error)?;

        resolve_content_root(&guard)?
    };
    let id = request.id;

    tauri::async_runtime::spawn_blocking(move || {
        ContentStore::new(root)
            .remove(&id)
            .map_err(CommandError::service)
    })
    .await
    .map_err(|error| CommandError::service(format!("content worker failed: {error}")))?
}

#[tauri::command(rename = "content.verify")]
pub async fn content_verify(
    app: tauri::AppHandle,
    guard: State<'_, Mutex<PathGuard>>,
    request: ContentPackRequest,
) -> Result<ContentVerifyResult, CommandError> {
    let root = {
        let guard = guard.lock().map_err(lock_error)?;

        resolve_content_root(&guard)?
    };
    let id = request.id;

    tauri::async_runtime::spawn_blocking(move || {
        let store = ContentStore::new(root);
        let emitter = app.clone();
        let progress_id = id.clone();
        let mut progress = |done: usize, total: usize| {
            let _ = emitter.emit(
                CONTENT_PROGRESS_EVENT,
                ContentProgress {
                    id: progress_id.clone(),
                    phase: "verify".into(),
                    done: done as u64,
                    total: total as u64,
                },
            );
        };

        store
            .verify_with_progress(&id, &mut progress)
            .map_err(CommandError::service)
    })
    .await
    .map_err(|error| CommandError::service(format!("content worker failed: {error}")))?
}

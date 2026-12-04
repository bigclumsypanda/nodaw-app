use std::path::PathBuf;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::State;

use crate::content::library::candidates::{candidates, LibraryCandidate, MAX_CANDIDATES};
use crate::security::error::CommandError;
use crate::security::path_guard::PathGuard;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AssistantLocations {
    pub platform: &'static str,
    pub libraries: String,
    pub exports: String,
    pub content: Option<String>,
    pub clap: Option<String>,
    pub vst3: Option<String>,
}

fn user_plugin_folder(app: &tauri::AppHandle, format: &str) -> Option<String> {
    use tauri::Manager as _;

    let home = app.path().home_dir().ok()?;

    crate::plugin_host::default_folders()
        .into_iter()
        .find(|folder| {
            folder.starts_with(&home)
                && folder
                    .file_name()
                    .and_then(|name| name.to_str())
                    .is_some_and(|name| name.trim_start_matches('.').eq_ignore_ascii_case(format))
        })
        .map(|folder| folder.to_string_lossy().into_owned())
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LibraryCandidatesRequest {
    #[serde(default)]
    pub folder: Option<String>,
}

fn lock_error(_: std::sync::PoisonError<std::sync::MutexGuard<'_, PathGuard>>) -> CommandError {
    CommandError::service("path guard lock is poisoned")
}

fn libraries_folder(app: &tauri::AppHandle) -> Result<PathBuf, CommandError> {
    use tauri::Manager as _;

    app.path()
        .document_dir()
        .map(|documents| documents.join("NoDAW").join("Libraries"))
        .map_err(|error| CommandError::service(format!("no documents folder: {error}")))
}

fn exports_folder(app: &tauri::AppHandle) -> Result<PathBuf, CommandError> {
    use tauri::Manager as _;

    app.path()
        .audio_dir()
        .map(|music| music.join("NoDAW"))
        .map_err(|error| CommandError::service(format!("no music folder: {error}")))
}

fn created(folder: PathBuf) -> Result<String, CommandError> {
    crate::filesystem::ensure_directory(&folder).map_err(|error| {
        CommandError::service(format!("cannot create {}: {error}", folder.display()))
    })?;

    Ok(folder.to_string_lossy().into_owned())
}

#[tauri::command(rename = "assistant.locations")]
pub fn assistant_locations(
    app: tauri::AppHandle,
    guard: State<'_, Mutex<PathGuard>>,
) -> Result<AssistantLocations, CommandError> {
    let content = {
        let guard = guard.lock().map_err(lock_error)?;

        crate::commands::content::resolve_content_root(&guard)
            .ok()
            .map(|root| root.to_string_lossy().into_owned())
    };

    Ok(AssistantLocations {
        platform: if cfg!(windows) {
            "windows"
        } else if cfg!(target_os = "macos") {
            "macos"
        } else {
            "linux"
        },
        libraries: created(libraries_folder(&app)?)?,
        exports: created(exports_folder(&app)?)?,
        content,
        clap: user_plugin_folder(&app, "clap"),
        vst3: user_plugin_folder(&app, "vst3"),
    })
}

#[tauri::command(rename = "assistant.library_candidates")]
pub async fn assistant_library_candidates(
    app: tauri::AppHandle,
    guard: State<'_, Mutex<PathGuard>>,
    request: LibraryCandidatesRequest,
) -> Result<Vec<LibraryCandidate>, CommandError> {
    let root = match request.folder {
        Some(folder) => guard.lock().map_err(lock_error)?.register_named(&folder)?,
        None => PathBuf::from(created(libraries_folder(&app)?)?),
    };

    if !root.is_dir() {
        return Err(CommandError::service(format!(
            "{} is not a folder",
            root.display()
        )));
    }

    tauri::async_runtime::spawn_blocking(move || {
        let mut found = candidates(&root);

        found.truncate(MAX_CANDIDATES);
        found
    })
    .await
    .map_err(|error| CommandError::service(format!("listing the libraries failed: {error}")))
}

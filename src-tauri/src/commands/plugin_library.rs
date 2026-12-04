use std::path::{Path, PathBuf};
use std::sync::Mutex;

use base64::Engine as _;
use serde::{Deserialize, Serialize};
use tauri::{Manager as _, State};

use crate::plugin_host::{
    emit_event, plugins, sfizz_sounds, PluginEvent, SfizzSounds, MAX_STATE_BYTES,
};
use crate::security::error::CommandError;
use crate::security::path_guard::{PathGuard, ScopeKind};

const FOLDER: &str = "plugin-library";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LibraryStateRequest {
    pub sha256: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LibraryPruneRequest {
    pub keep: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PickSfzRequest {
    pub kind: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AddSfzRequest {
    pub source: String,
    #[serde(default)]
    pub assistant: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryState {
    pub base64: String,
}

fn folder(app: &tauri::AppHandle) -> Result<PathBuf, CommandError> {
    app.path()
        .app_data_dir()
        .map(|data| data.join(FOLDER))
        .map_err(|error| CommandError::service(format!("no app data folder: {error}")))
}

fn checked(sha256: &str) -> Result<&str, CommandError> {
    let valid = sha256.len() == 64
        && sha256
            .chars()
            .all(|c| c.is_ascii_digit() || ('a'..='f').contains(&c));

    if valid {
        Ok(sha256)
    } else {
        Err(CommandError::service("not a plugin state hash"))
    }
}

#[tauri::command(rename = "plugins.library_keep")]
pub fn plugins_library_keep(
    app: tauri::AppHandle,
    request: LibraryStateRequest,
) -> Result<(), CommandError> {
    let sha256 = checked(&request.sha256)?;
    let state = plugins()
        .hub
        .states()
        .get(sha256)
        .ok_or_else(|| CommandError::service("the sound's plugin state is not loaded"))?;
    let folder = folder(&app)?;

    store(&folder, sha256, &state)
}

fn store(folder: &Path, sha256: &str, state: &[u8]) -> Result<(), CommandError> {
    let file = folder.join(format!("{sha256}.state"));

    if file.is_file() {
        return Ok(());
    }

    std::fs::create_dir_all(folder)
        .and_then(|_| crate::filesystem::atomic_write(&file, state))
        .map_err(|error| CommandError::service(format!("cannot keep the plugin state: {error}")))
}

#[tauri::command(rename = "plugins.library_load")]
pub fn plugins_library_load(
    app: tauri::AppHandle,
    request: LibraryStateRequest,
) -> Result<LibraryState, CommandError> {
    let sha256 = checked(&request.sha256)?;
    let file = folder(&app)?.join(format!("{sha256}.state"));
    let size = std::fs::metadata(&file)
        .map_err(|_| CommandError::service("the library no longer has this sound's plugin state"))?
        .len();

    if size > MAX_STATE_BYTES as u64 {
        return Err(CommandError::service(
            "the library's plugin state is too large",
        ));
    }

    let bytes = std::fs::read(&file)
        .map_err(|error| CommandError::service(format!("cannot read the plugin state: {error}")))?;
    let base64 = base64::engine::general_purpose::STANDARD.encode(&bytes);

    plugins()
        .hub
        .states()
        .register(sha256, bytes)
        .map_err(CommandError::service)?;

    Ok(LibraryState { base64 })
}

#[tauri::command(rename = "plugins.library_prune")]
pub fn plugins_library_prune(
    app: tauri::AppHandle,
    request: LibraryPruneRequest,
) -> Result<(), CommandError> {
    let folder = folder(&app)?;
    let Ok(entries) = std::fs::read_dir(&folder) else {
        return Ok(());
    };

    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        let kept = name
            .strip_suffix(".state")
            .is_some_and(|sha256| request.keep.iter().any(|keep| keep == sha256));

        if name.ends_with(".state") && !kept {
            let _ = std::fs::remove_file(entry.path());
        }
    }

    Ok(())
}

fn lock_error(_: std::sync::PoisonError<std::sync::MutexGuard<'_, PathGuard>>) -> CommandError {
    CommandError::service("path guard lock is poisoned")
}

#[tauri::command(rename = "plugins.library_pick_sfz")]
pub async fn plugins_library_pick_sfz(
    guard: State<'_, Mutex<PathGuard>>,
    request: PickSfzRequest,
) -> Result<Option<String>, CommandError> {
    let dialog = rfd::AsyncFileDialog::new().set_title("Add SFZ instruments as sfizz sounds");
    let picked = if request.kind == "file" {
        dialog
            .add_filter("SFZ instruments", &["sfz"])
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

#[tauri::command(rename = "plugins.library_add_sfz")]
pub async fn plugins_library_add_sfz(
    app: tauri::AppHandle,
    guard: State<'_, Mutex<PathGuard>>,
    request: AddSfzRequest,
) -> Result<SfizzSounds, CommandError> {
    let (source, boundary): (_, Option<std::path::PathBuf>) = {
        let mut guard = guard.lock().map_err(lock_error)?;
        let source = if request.assistant {
            guard.register_named(&request.source)?
        } else {
            guard.authorize(
                &request.source,
                "plugins.library_add_sfz",
                &[
                    ScopeKind::UserSelectedDirectory,
                    ScopeKind::UserSelectedFile,
                ],
            )?
        };

        (source, None)
    };
    let folder = folder(&app)?;

    tauri::async_runtime::spawn_blocking(move || {
        let progress =
            |done: usize, total: usize| emit_event(PluginEvent::SfzProgress { done, total });
        let made =
            sfizz_sounds(&source, boundary.as_deref(), &progress).map_err(CommandError::service)?;

        for sound in &made.sounds {
            plugins()
                .hub
                .states()
                .register(&sound.state_sha256, sound.state.clone())
                .map_err(CommandError::service)?;
            store(&folder, &sound.state_sha256, &sound.state)?;
        }

        Ok(made)
    })
    .await
    .map_err(|error| CommandError::service(format!("sfizz sound worker failed: {error}")))?
}

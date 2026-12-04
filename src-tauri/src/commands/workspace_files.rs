use std::path::{Path, PathBuf};
use std::sync::Mutex;

use base64::{engine::general_purpose::STANDARD as BASE64_STANDARD, Engine as _};
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::commands::project_file::PickedPath;
use crate::filesystem::{atomic_write, read_binary_file};
use crate::format::workspace_files::{picker_extensions, type_for_name};
use crate::format::MAX_WORKSPACE_FILE_BYTES;
use crate::persistence::workspace_files::{
    workspace_file_store, StoredWorkspaceFile, WorkspaceBlobs,
};
use crate::security::error::CommandError;
use crate::security::path_guard::PathGuard;

fn lock_error(_: std::sync::PoisonError<std::sync::MutexGuard<'_, PathGuard>>) -> CommandError {
    CommandError::service("path guard lock is poisoned")
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PickedWorkspaceFiles {
    files: Vec<StoredWorkspaceFile>,
    rejected: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ImportWorkspaceFileRequest {
    name: String,
    data_base64: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ImportDroppedRequest {
    paths: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ImportNamedRequest {
    paths: Vec<String>,
}

const MAX_NAMED_PATHS: usize = 32;

#[cfg(target_os = "macos")]
const ACCESS_HINT: &str = "macOS does not let NoDAW read it: allow NoDAW in System Settings → Privacy & Security → Files and Folders (or Full Disk Access), or move the file to a folder NoDAW may read";
#[cfg(not(target_os = "macos"))]
const ACCESS_HINT: &str = "the system does not let NoDAW read it: check the file's permissions, or move it to a folder NoDAW may read";

// Only the OS's last drop may be imported as dropped files, so the webview never names a path itself.
#[derive(Debug, Default)]
pub struct DroppedPaths(Mutex<Vec<PathBuf>>);

impl DroppedPaths {
    pub fn remember(&self, paths: &[PathBuf]) {
        if let Ok(mut held) = self.0.lock() {
            *held = paths.to_vec();
        }
    }

    pub(crate) fn held(&self, requested: &[String]) -> Vec<PathBuf> {
        let Ok(held) = self.0.lock() else {
            return Vec::new();
        };

        held.iter()
            .filter(|path| {
                requested
                    .iter()
                    .any(|wanted| Path::new(wanted) == path.as_path())
            })
            .cloned()
            .collect()
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WorkspaceFileRequest {
    sha256: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExportWorkspaceFileRequest {
    sha256: String,
    name: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceFileBytes {
    data_base64: String,
}

#[tauri::command(rename = "workspace_files.pick")]
pub async fn workspace_files_pick(
    guard: State<'_, Mutex<PathGuard>>,
) -> Result<Option<PickedWorkspaceFiles>, CommandError> {
    let picked = rfd::AsyncFileDialog::new()
        .add_filter("Images and documents", &picker_extensions())
        .pick_files()
        .await;

    let Some(files) = picked else {
        return Ok(None);
    };

    let paths: Vec<PathBuf> = files
        .into_iter()
        .map(|file| file.path().to_path_buf())
        .collect();

    import_all(&guard, paths).await.map(Some)
}

#[tauri::command(rename = "workspace_files.import_dropped")]
pub async fn workspace_files_import_dropped(
    guard: State<'_, Mutex<PathGuard>>,
    dropped: State<'_, DroppedPaths>,
    request: ImportDroppedRequest,
) -> Result<PickedWorkspaceFiles, CommandError> {
    let held = dropped.held(&request.paths);
    let mut result = import_all(&guard, held.clone()).await?;

    for path in request
        .paths
        .iter()
        .map(PathBuf::from)
        .filter(|path| !held.contains(path))
    {
        result.rejected.push(format!(
            "{}: drop it on the window again",
            display_name(&path)
        ));
    }

    Ok(result)
}

#[tauri::command(rename = "workspace_files.import_path")]
pub async fn workspace_files_import_path(
    guard: State<'_, Mutex<PathGuard>>,
    request: ImportNamedRequest,
) -> Result<PickedWorkspaceFiles, CommandError> {
    if request.paths.len() > MAX_NAMED_PATHS {
        return Err(CommandError::service(format!(
            "at most {MAX_NAMED_PATHS} files at a time"
        )));
    }

    let mut result = PickedWorkspaceFiles {
        files: Vec::new(),
        rejected: Vec::new(),
    };
    let mut allowed = Vec::new();

    {
        let mut guard = guard.lock().map_err(lock_error)?;

        for path in &request.paths {
            match guard.register_named(path) {
                Ok(resolved) if resolved.is_dir() => result
                    .rejected
                    .push(format!("{path}: a folder; name the files in it")),
                Ok(resolved) => allowed.push(resolved),
                Err(error) => result.rejected.push(format!("{path}: {error}")),
            }
        }
    }

    store_all(allowed, result).await
}

async fn import_all(
    guard: &Mutex<PathGuard>,
    paths: Vec<PathBuf>,
) -> Result<PickedWorkspaceFiles, CommandError> {
    let mut result = PickedWorkspaceFiles {
        files: Vec::new(),
        rejected: Vec::new(),
    };
    let mut allowed = Vec::new();

    {
        let mut guard = guard.lock().map_err(lock_error)?;

        for path in paths {
            match guard.register_user_selected_file(path.clone()) {
                Ok(resolved) => allowed.push(resolved),
                Err(_) => result.rejected.push(format!(
                    "{}: not a file that can be added",
                    display_name(&path)
                )),
            }
        }
    }

    store_all(allowed, result).await
}

async fn store_all(
    allowed: Vec<PathBuf>,
    mut result: PickedWorkspaceFiles,
) -> Result<PickedWorkspaceFiles, CommandError> {
    tauri::async_runtime::spawn_blocking(move || {
        for path in allowed {
            match import_path(&path) {
                Ok(file) => result.files.push(file),
                Err(reason) => result.rejected.push(reason),
            }
        }

        result
    })
    .await
    .map_err(|error| CommandError::service(format!("file import worker failed: {error}")))
}

fn display_name(path: &Path) -> String {
    path.file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.to_string_lossy().into_owned())
}

#[tauri::command(rename = "workspace_files.import", async)]
pub fn workspace_files_import(
    request: ImportWorkspaceFileRequest,
) -> Result<StoredWorkspaceFile, CommandError> {
    if request.data_base64.len() > MAX_WORKSPACE_FILE_BYTES / 3 * 4 + 4 {
        return Err(CommandError::service(format!(
            "{}: files up to {} MB can be added",
            request.name,
            MAX_WORKSPACE_FILE_BYTES / (1024 * 1024)
        )));
    }

    let bytes = BASE64_STANDARD
        .decode(request.data_base64.as_bytes())
        .map_err(|_| CommandError::service("the file data is not base64"))?;

    workspace_file_store()
        .import(&request.name, &bytes)
        .map_err(CommandError::service)
}

#[tauri::command(rename = "workspace_files.read", async)]
pub fn workspace_files_read(
    request: WorkspaceFileRequest,
) -> Result<WorkspaceFileBytes, CommandError> {
    let bytes = workspace_file_store()
        .read(&request.sha256)
        .map_err(CommandError::service)?;

    Ok(WorkspaceFileBytes {
        data_base64: BASE64_STANDARD.encode(bytes),
    })
}

#[tauri::command(rename = "workspace_files.export")]
pub async fn workspace_files_export(
    guard: State<'_, Mutex<PathGuard>>,
    request: ExportWorkspaceFileRequest,
) -> Result<Option<PickedPath>, CommandError> {
    let bytes = workspace_file_store()
        .read(&request.sha256)
        .map_err(CommandError::service)?;
    let suggested = Path::new(&request.name)
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("file")
        .to_string();
    let picked = rfd::AsyncFileDialog::new()
        .set_file_name(suggested)
        .save_file()
        .await;

    let Some(file) = picked else {
        return Ok(None);
    };

    let resolved = {
        let mut guard = guard.lock().map_err(lock_error)?;

        guard.register_user_selected_file(file.path().to_path_buf())?
    };

    atomic_write(&resolved, &bytes)?;

    Ok(Some(PickedPath {
        path: resolved.to_string_lossy().into_owned(),
    }))
}

fn import_path(path: &Path) -> Result<StoredWorkspaceFile, String> {
    let name = display_name(path);

    if type_for_name(&name).is_none() {
        return Err(format!("{name}: this file type is not supported"));
    }

    let (bytes, _) = read_binary_file(path, Some(MAX_WORKSPACE_FILE_BYTES as u64))
        .map_err(|error| read_refusal(&name, &error))?;

    workspace_file_store().import(&name, &bytes)
}

fn read_refusal(name: &str, error: &std::io::Error) -> String {
    match error.kind() {
        std::io::ErrorKind::NotFound => format!("{name}: no such file on this computer"),
        std::io::ErrorKind::PermissionDenied => format!("{name}: {ACCESS_HINT}"),
        std::io::ErrorKind::InvalidData => format!(
            "{name}: files up to {} MB can be added",
            MAX_WORKSPACE_FILE_BYTES / (1024 * 1024)
        ),
        _ => format!("{name}: {error}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn says_why_a_named_file_could_not_be_read() {
        let missing = std::io::Error::from(std::io::ErrorKind::NotFound);
        let denied = std::io::Error::from(std::io::ErrorKind::PermissionDenied);

        assert_eq!(
            read_refusal("whoosh.mp3", &missing),
            "whoosh.mp3: no such file on this computer"
        );
        assert_eq!(
            read_refusal("whoosh.mp3", &denied),
            format!("whoosh.mp3: {ACCESS_HINT}")
        );
    }

    #[test]
    fn imports_only_what_the_last_drop_brought() {
        let dropped = DroppedPaths::default();

        dropped.remember(&[PathBuf::from("/home/me/brief.md")]);
        dropped.remember(&[PathBuf::from("/home/me/mood.png")]);

        let asked = [
            "/home/me/brief.md".to_string(),
            "/home/me/mood.png".to_string(),
            "/etc/passwd".to_string(),
        ];

        assert_eq!(
            dropped.held(&asked),
            vec![PathBuf::from("/home/me/mood.png")]
        );
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WorkspaceFilePeaksRequest {
    sha256: String,
    points: usize,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceFilePeaks {
    seconds: f64,
    peaks: Vec<f32>,
}

const MAX_PEAK_POINTS: usize = 1024;

#[tauri::command(rename = "workspace_files.peaks", async)]
pub fn workspace_files_peaks(
    request: WorkspaceFilePeaksRequest,
) -> Result<WorkspaceFilePeaks, CommandError> {
    let store = workspace_file_store();
    let points = request.points.clamp(1, MAX_PEAK_POINTS);
    let dir = store
        .derived(&request.sha256)
        .ok_or_else(|| CommandError::service("not a file hash"))?;
    let cached = dir.join(format!("peaks-{points}.json"));

    if let Some(peaks) = std::fs::read(&cached)
        .ok()
        .and_then(|bytes| serde_json::from_slice::<WorkspaceFilePeaks>(&bytes).ok())
    {
        return Ok(peaks);
    }

    let bytes = store.read(&request.sha256).map_err(CommandError::service)?;
    let decoded = nodaw_models::audio::decode(&bytes, 20 * 60).map_err(CommandError::service)?;
    let peaks = WorkspaceFilePeaks {
        seconds: decoded.seconds(),
        peaks: crate::commands::music_analysis::peaks(&decoded.samples, points),
    };

    if crate::filesystem::ensure_directory(&dir).is_ok() {
        if let Ok(json) = serde_json::to_vec(&peaks) {
            let _ = atomic_write(&cached, &json);
        }
    }

    Ok(peaks)
}

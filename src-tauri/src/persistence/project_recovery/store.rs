use super::files::{
    ensure_project_dir, is_quarantined_name, project_dir, quarantine_project_dir, read_meta_file,
    recovery_root, write_meta_file, META_NAME,
};
use super::{
    ProjectRecoveryError, ProjectRecoveryMeta, ProjectRecoveryScan, PROJECT_RECOVERY_SCHEMA_VERSION,
};
use crate::filesystem::{atomic_write, read_binary_file};
use crate::format::container::{ContainerEntries, SongEntry};
use crate::format::project::{
    manifest::parse_manifest_value, open::open_project, write::write_project_entries,
};
use crate::format::{MAX_ARCHIVE_BYTES, MAX_TOTAL_UNCOMPRESSED};
use crate::persistence::project_store::{
    decode_assets, read_plugin_assets, read_project_samples, read_project_sounds,
    OpenedProjectPayload, ProjectAssetsRequest,
};
use crate::security::path_guard::PathGuard;
use serde::{Deserialize, Serialize};
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WriteProjectRecoveryRequest {
    pub revision: u64,
    pub persisted_revision: u64,
    pub canonical_path: Option<String>,
    pub manifest: serde_json::Value,
    pub songs: Vec<SongEntry>,
    #[serde(default)]
    pub assets: Option<ProjectAssetsRequest>,
}
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedProjectRecovery {
    pub project: OpenedProjectPayload,
    pub meta: ProjectRecoveryMeta,
}
fn store_error(message: String) -> ProjectRecoveryError {
    ProjectRecoveryError::Io(message)
}
pub fn write_project_recovery(
    guard: &PathGuard,
    request: &WriteProjectRecoveryRequest,
) -> Result<ProjectRecoveryMeta, ProjectRecoveryError> {
    let manifest =
        parse_manifest_value(request.manifest.clone()).map_err(|e| store_error(e.to_string()))?;
    let text = serde_json::to_string(&manifest).map_err(|e| store_error(e.to_string()))?;
    let assets = decode_assets(request.assets.as_ref(), MAX_TOTAL_UNCOMPRESSED)
        .map_err(|e| store_error(e.to_string()))?;
    let bytes = write_project_entries(&ContainerEntries {
        manifest: text,
        songs: request.songs.clone(),
        sounds: assets.sounds,
        samples: assets.samples,
        pinned: assets.pinned,
        plugins: assets.plugins,
        plugin_states: assets.plugin_states,
        frozen: Vec::new(),
        files: Vec::new(),
    })
    .map_err(|e| store_error(e.to_string()))?;
    let project_id = manifest.project.id;
    let dir = ensure_project_dir(guard, "project_recovery.write", &project_id)?;
    let previous = read_meta_file(&dir.join(META_NAME)).ok().flatten();
    let mut nonce = [0u8; 8];
    getrandom::fill(&mut nonce).map_err(|e| store_error(e.to_string()))?;
    let snapshot_file = format!("snapshot-{:016x}.nodaw", u64::from_le_bytes(nonce));
    atomic_write(&dir.join(&snapshot_file), &bytes).map_err(|e| store_error(e.to_string()))?;
    let meta = ProjectRecoveryMeta {
        schema: PROJECT_RECOVERY_SCHEMA_VERSION,
        project_id,
        project_name: manifest.project.name,
        revision: request.revision,
        persisted_revision: request.persisted_revision,
        snapshot_at: crate::persistence::fingerprint::rfc3339_now(),
        snapshot_file,
        canonical_path: request.canonical_path.clone(),
    };
    write_meta_file(&dir.join(META_NAME), &meta)?;
    if let Some(previous) = previous {
        let _ = std::fs::remove_file(dir.join(previous.snapshot_file));
    }
    Ok(meta)
}
pub fn open_project_recovery(
    guard: &PathGuard,
    project_id: &str,
) -> Result<OpenedProjectRecovery, ProjectRecoveryError> {
    let dir = project_dir(guard, "project_recovery.open", project_id)?;
    let meta = read_meta_file(&dir.join(META_NAME))?
        .ok_or_else(|| store_error("missing recovery metadata".into()))?;
    let (bytes, _) = read_binary_file(
        &dir.join(&meta.snapshot_file),
        Some(MAX_ARCHIVE_BYTES as u64),
    )
    .map_err(|e| store_error(e.to_string()))?;
    let document = open_project(&bytes).map_err(|e| store_error(e.to_string()))?;
    if meta.project_id != project_id || document.manifest.project.id != project_id {
        return Err(store_error("recovery identity mismatch".into()));
    }
    let sounds =
        read_project_sounds(&bytes, &document.sounds).map_err(|e| store_error(e.to_string()))?;
    let samples =
        read_project_samples(&bytes, &document.samples).map_err(|e| store_error(e.to_string()))?;
    let (plugins, plugin_states) =
        read_plugin_assets(&bytes, &document.plugins, &document.plugin_states)
            .map_err(|e| store_error(e.to_string()))?;
    Ok(OpenedProjectRecovery {
        project: OpenedProjectPayload {
            manifest: document.manifest,
            songs: document.songs,
            sounds,
            samples,
            plugins,
            plugin_states,
        },
        meta,
    })
}
pub fn list_project_recovery(
    guard: &PathGuard,
) -> Result<ProjectRecoveryScan, ProjectRecoveryError> {
    let root = recovery_root(guard, "project_recovery.list")?;
    let mut records = Vec::new();
    let mut diagnostics = Vec::new();

    let mut entries = match crate::filesystem::read_directory(&root) {
        Ok(entries) => entries
            .into_iter()
            .filter(|entry| entry.kind == crate::filesystem::DirectoryEntryKind::Directory)
            .map(|entry| entry.name.to_string_lossy().into_owned())
            .collect::<Vec<String>>(),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Ok(ProjectRecoveryScan {
                records,
                diagnostics,
            })
        }
        Err(error) => return Err(store_error(format!("cannot scan recovery area: {error}"))),
    };
    entries.sort();

    for project_id in entries {
        if is_quarantined_name(&project_id) {
            continue;
        }

        let dir = root.join(&project_id);
        let meta = match read_meta_file(&dir.join(META_NAME)) {
            Ok(Some(meta)) => meta,
            Ok(None) => {
                quarantine_project_dir(&root, &project_id);
                diagnostics.push(format!(
                    "project recovery '{project_id}' was ignored: missing metadata"
                ));
                continue;
            }
            Err(error) => {
                quarantine_project_dir(&root, &project_id);
                diagnostics.push(format!(
                    "project recovery '{project_id}' was ignored: {error}"
                ));
                continue;
            }
        };

        match read_binary_file(
            &dir.join(&meta.snapshot_file),
            Some(MAX_ARCHIVE_BYTES as u64),
        ) {
            Ok((bytes, _)) => match open_project(&bytes) {
                Ok(document)
                    if document.manifest.project.id == project_id
                        && meta.project_id == project_id =>
                {
                    records.push(meta)
                }
                Ok(_) => {
                    quarantine_project_dir(&root, &project_id);
                    diagnostics.push(format!(
                        "project recovery '{project_id}' was ignored: identity mismatch"
                    ));
                }
                Err(error) => {
                    quarantine_project_dir(&root, &project_id);
                    diagnostics.push(format!(
                        "project recovery '{project_id}' was ignored: {error}"
                    ));
                }
            },
            Err(error) => {
                quarantine_project_dir(&root, &project_id);
                diagnostics.push(format!(
                    "project recovery '{project_id}' was ignored: cannot read snapshot: {error}"
                ));
            }
        }
    }

    Ok(ProjectRecoveryScan {
        records,
        diagnostics,
    })
}

pub fn retire_project_recovery(
    guard: &PathGuard,
    project_id: &str,
    persisted_revision: u64,
) -> Result<(), ProjectRecoveryError> {
    let dir = project_dir(guard, "project_recovery.retire", project_id)?;

    if let Ok(Some(meta)) = read_meta_file(&dir.join(META_NAME)) {
        if meta.revision > persisted_revision {
            return Ok(());
        }
    }

    match std::fs::remove_dir_all(&dir) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(store_error(format!(
            "cannot retire recovery snapshot: {error}"
        ))),
    }
}

pub fn delete_project_recovery(
    guard: &PathGuard,
    project_id: &str,
) -> Result<(), ProjectRecoveryError> {
    let dir = project_dir(guard, "project_recovery.delete", project_id)?;

    match std::fs::remove_dir_all(&dir) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(store_error(format!(
            "cannot remove recovery snapshot: {error}"
        ))),
    }
}

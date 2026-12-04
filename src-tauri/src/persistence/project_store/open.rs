use std::path::Path;

use crate::filesystem::read_binary_file;
use crate::format::project::open::open_project;
use crate::format::MAX_ARCHIVE_BYTES;
use crate::persistence::document_store::DocumentStoreError;
use crate::persistence::fingerprint::fingerprint_from_bytes;

use super::{
    read_plugin_assets, read_project_samples, read_project_sounds, FrozenStems, OpenedProject,
    OpenedProjectPayload,
};
use crate::format::container::{read_asset, FILES_PREFIX, FROZEN_PREFIX};
use crate::persistence::workspace_files::WorkspaceBlobs;

#[cfg(test)]
pub fn open_project_file(resolved: &Path) -> Result<OpenedProject, DocumentStoreError> {
    open_project_file_with(resolved, &super::NoFrozenStems, &super::NoWorkspaceFiles)
}

pub fn open_project_file_with(
    resolved: &Path,
    frozen: &dyn FrozenStems,
    files: &dyn WorkspaceBlobs,
) -> Result<OpenedProject, DocumentStoreError> {
    let (bytes, size) =
        read_binary_file(resolved, Some(MAX_ARCHIVE_BYTES as u64)).map_err(|error| {
            DocumentStoreError::OpenIo {
                message: format!("cannot read the project file: {error}"),
            }
        })?;
    let metadata =
        std::fs::symlink_metadata(resolved).map_err(|error| DocumentStoreError::OpenIo {
            message: format!("cannot inspect the project file: {error}"),
        })?;
    let fingerprint = fingerprint_from_bytes(
        resolved,
        &bytes,
        size,
        metadata.modified().unwrap_or(std::time::UNIX_EPOCH),
    );

    let document = open_project(&bytes)?;
    let sounds = read_project_sounds(&bytes, &document.sounds)?;
    let samples = read_project_samples(&bytes, &document.samples)?;
    let (plugins, plugin_states) =
        read_plugin_assets(&bytes, &document.plugins, &document.plugin_states)?;

    for stem in document
        .manifest
        .songs
        .iter()
        .flat_map(|song| song.frozen.iter())
    {
        let entry = format!("{FROZEN_PREFIX}{}.flac", stem.hash);

        if !document
            .frozen
            .iter()
            .any(|asset| entry.ends_with(&asset.name))
        {
            continue;
        }

        let flac = read_asset(&bytes, &entry).map_err(|error| DocumentStoreError::OpenIo {
            message: format!("cannot read '{entry}': {error}"),
        })?;

        frozen
            .import(&stem.hash, &flac, stem.frames)
            .map_err(|message| DocumentStoreError::OpenIo { message })?;
    }

    for descriptor in &document.samples {
        let Some((prefix, file)) =
            crate::format::workspace_files::parse_take_stem_sample(&descriptor.name)
        else {
            continue;
        };
        let Some(take) = document
            .manifest
            .files
            .iter()
            .find(|take| take.sha256.starts_with(prefix))
        else {
            continue;
        };
        let entry = format!(
            "{}{}",
            crate::format::container::SAMPLES_PREFIX,
            descriptor.name
        );
        let stem = read_asset(&bytes, &entry).map_err(|error| DocumentStoreError::OpenIo {
            message: format!("cannot read '{entry}': {error}"),
        })?;

        files
            .put_stem(&take.sha256, file, &stem)
            .map_err(|message| DocumentStoreError::OpenIo { message })?;
    }

    for asset in &document.files {
        let entry = format!("{FILES_PREFIX}{}", asset.name);
        let bytes = read_asset(&bytes, &entry).map_err(|error| DocumentStoreError::OpenIo {
            message: format!("cannot read '{entry}': {error}"),
        })?;

        if let Some(hash) = crate::format::workspace_files::analysis_hash(&asset.name) {
            files
                .put_analysis(hash, &bytes)
                .map_err(|message| DocumentStoreError::OpenIo { message })?;

            continue;
        }

        let hash = asset
            .name
            .split_once('.')
            .map_or(asset.name.as_str(), |(hash, _)| hash);

        files
            .put(hash, &bytes)
            .map_err(|message| DocumentStoreError::OpenIo { message })?;
    }

    Ok(OpenedProject {
        path: resolved.to_string_lossy().into_owned(),
        project: OpenedProjectPayload {
            manifest: document.manifest,
            songs: document.songs,
            sounds,
            samples,
            plugins,
            plugin_states,
        },
        fingerprint,
    })
}

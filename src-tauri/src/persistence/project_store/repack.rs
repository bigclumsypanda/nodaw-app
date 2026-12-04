use crate::format::container::{
    read_asset, AssetDescriptor, AssetEntry, ContainerEntries, FILES_PREFIX, FROZEN_PREFIX,
    PINNED_PREFIX, PLUGINS_PREFIX, PLUGIN_STATES_PREFIX, SAMPLES_PREFIX, SOUNDS_PREFIX,
};
use crate::format::project::open::open_project;
use crate::format::project::write::write_project_entries;

use super::FrozenStems;

pub fn embed_frozen_stems(
    bytes: &[u8],
    frozen: &dyn FrozenStems,
) -> Result<(Vec<u8>, Vec<String>), String> {
    let document = open_project(bytes).map_err(|error| error.to_string())?;
    let absent: std::collections::BTreeSet<&str> = document
        .manifest
        .songs
        .iter()
        .flat_map(|song| song.frozen.iter())
        .map(|stem| stem.hash.as_str())
        .filter(|hash| {
            !document
                .frozen
                .iter()
                .any(|asset| asset.name == format!("{hash}.flac"))
        })
        .collect();

    if absent.is_empty() {
        return Ok((bytes.to_vec(), Vec::new()));
    }

    let read = |prefix: &str, assets: &[AssetDescriptor]| -> Result<Vec<AssetEntry>, String> {
        assets
            .iter()
            .map(|asset| {
                read_asset(bytes, &format!("{prefix}{}", asset.name))
                    .map(|content| AssetEntry::new(asset.name.clone(), content))
                    .map_err(|error| error.to_string())
            })
            .collect()
    };
    let mut entries = ContainerEntries {
        manifest: serde_json::to_string(&document.manifest).map_err(|error| error.to_string())?,
        songs: document.songs.clone(),
        sounds: read(SOUNDS_PREFIX, &document.sounds)?,
        samples: read(SAMPLES_PREFIX, &document.samples)?,
        pinned: read(PINNED_PREFIX, &document.pinned)?,
        plugins: read(PLUGINS_PREFIX, &document.plugins)?,
        plugin_states: read(PLUGIN_STATES_PREFIX, &document.plugin_states)?,
        frozen: read(FROZEN_PREFIX, &document.frozen)?,
        files: read(FILES_PREFIX, &document.files)?,
    };
    let mut unavailable = Vec::new();

    for hash in absent {
        match frozen.flac(hash) {
            Ok(flac) => entries
                .frozen
                .push(AssetEntry::new(format!("{hash}.flac"), flac)),
            Err(_) => unavailable.push(hash.to_string()),
        }
    }

    let repacked = write_project_entries(&entries).map_err(|error| error.to_string())?;

    Ok((repacked, unavailable))
}

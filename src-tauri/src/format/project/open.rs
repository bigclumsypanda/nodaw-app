use super::manifest::{parse_manifest_value, ProjectManifest};
use crate::format::{
    container::{read_container, AssetDescriptor, SongEntry},
    error::OpenError,
    MAX_SCORE_CHARS,
};
use std::collections::{HashMap, HashSet};

#[derive(Debug, Clone)]
pub struct ProjectDocument {
    pub manifest: ProjectManifest,
    pub songs: Vec<SongEntry>,
    pub sounds: Vec<AssetDescriptor>,
    pub samples: Vec<AssetDescriptor>,
    pub pinned: Vec<AssetDescriptor>,
    pub plugins: Vec<AssetDescriptor>,
    pub plugin_states: Vec<AssetDescriptor>,
    pub frozen: Vec<AssetDescriptor>,
    pub files: Vec<AssetDescriptor>,
}

pub fn open_project(bytes: &[u8]) -> Result<ProjectDocument, OpenError> {
    let entries = read_container(bytes)?;
    let value = serde_json::from_str(&entries.manifest)
        .map_err(|e| OpenError::schema_issue("manifest", format!("invalid JSON: {e}")))?;
    let manifest = parse_manifest_value(value)?;
    let songs = ordered_songs(&manifest, entries.songs)?;

    let pinned_names: HashSet<&str> = entries
        .pinned
        .iter()
        .map(|asset| asset.name.as_str())
        .collect();
    for render in &manifest.pinned {
        if !pinned_names.contains(render.entry.as_str()) {
            return Err(OpenError::schema_issue(
                "pinned",
                format!(
                    "pinned render '{}' is missing from the container",
                    render.entry
                ),
            ));
        }
    }
    let declared: HashSet<&str> = manifest
        .pinned
        .iter()
        .map(|render| render.entry.as_str())
        .collect();
    for asset in &entries.pinned {
        if !declared.contains(asset.name.as_str()) {
            return Err(OpenError::schema_issue(
                "pinned",
                format!("pinned entry '{}' has no manifest metadata", asset.name),
            ));
        }
    }

    super::plugin_sounds::validate(bytes, &entries.plugins, &entries.plugin_states)?;

    let frozen: HashSet<String> = manifest
        .songs
        .iter()
        .flat_map(|song| song.frozen.iter())
        .map(|stem| format!("{}.flac", stem.hash))
        .collect();

    if let Some(stray) = entries
        .frozen
        .iter()
        .find(|asset| !frozen.contains(&asset.name))
    {
        return Err(OpenError::schema_issue(
            "frozen",
            format!("frozen entry '{}' has no manifest metadata", stray.name),
        ));
    }

    validate_files(&manifest, &entries.files)?;

    Ok(ProjectDocument {
        manifest,
        songs,
        sounds: entries.sounds,
        samples: entries.samples,
        pinned: entries.pinned,
        plugins: entries.plugins,
        plugin_states: entries.plugin_states,
        frozen: entries.frozen,
        files: entries.files,
    })
}

fn validate_files(manifest: &ProjectManifest, files: &[AssetDescriptor]) -> Result<(), OpenError> {
    for asset in files {
        let declared = match crate::format::workspace_files::analysis_hash(&asset.name) {
            Some(hash) => manifest
                .files
                .iter()
                .any(|file| file.sha256 == hash && file.analysis.is_some()),
            None => manifest.files.iter().any(|file| {
                file.entry().as_deref() == Some(asset.name.as_str())
                    && file.size == asset.size as u64
            }),
        };

        if !declared {
            return Err(OpenError::schema_issue(
                "files",
                format!("file entry '{}' has no manifest metadata", asset.name),
            ));
        }
    }

    Ok(())
}

fn ordered_songs(
    manifest: &ProjectManifest,
    entries: Vec<SongEntry>,
) -> Result<Vec<SongEntry>, OpenError> {
    let mut scores: HashMap<String, String> = entries
        .into_iter()
        .map(|entry| (entry.id, entry.score))
        .collect();
    let mut songs = Vec::with_capacity(manifest.songs.len());

    for song in &manifest.songs {
        let score = scores.remove(&song.id).ok_or_else(|| {
            OpenError::schema_issue(
                "songs",
                format!("song '{}' has no songs/{}.nds", song.id, song.id),
            )
        })?;

        if score.chars().count() > MAX_SCORE_CHARS {
            return Err(OpenError::schema_issue(
                "songs",
                format!("song '{}' exceeds the score size limit", song.id),
            ));
        }

        songs.push(SongEntry {
            id: song.id.clone(),
            score,
        });
    }

    if let Some(stray) = scores.keys().next() {
        return Err(OpenError::schema_issue(
            "songs",
            format!("songs/{stray}.nds is not a song of the manifest"),
        ));
    }

    Ok(songs)
}

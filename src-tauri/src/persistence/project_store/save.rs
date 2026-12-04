use std::path::Path;

use base64::Engine as _;

use crate::filesystem::read_binary_file;
use crate::format::container::{AssetEntry, ContainerEntries};
use crate::format::project::manifest::parse_manifest_value;
use crate::format::project::open::open_project;
use crate::format::project::write::write_project_entries;
use crate::format::{
    MAX_ARCHIVE_BYTES, MAX_BINARY_ENTRY_BYTES, MAX_FROZEN, MAX_PINNED, MAX_PLUGIN_SOUNDS,
    MAX_PLUGIN_SOUND_BYTES, MAX_PLUGIN_STATES, MAX_SAMPLES, MAX_SOUNDS, MAX_TEXT_ENTRY_BYTES,
    MAX_TOTAL_UNCOMPRESSED,
};
use crate::persistence::document_store::{CommitFn, DocumentStoreError};
use crate::persistence::fingerprint::fingerprint_file;
use crate::persistence::workspace_files::WorkspaceBlobs;

use super::{
    BinaryAssetRequest, FrozenStems, ProjectAssetsRequest, SaveProjectRequest, SavedProject,
};

pub fn save_project_file(
    resolved: &Path,
    request: &SaveProjectRequest,
    commit: &CommitFn<'_>,
    frozen: &dyn FrozenStems,
    files: &dyn WorkspaceBlobs,
) -> Result<SavedProject, DocumentStoreError> {
    // The request is untrusted: stored bytes are re-serialized from the validated model, never the caller's raw JSON.
    let mut manifest = parse_manifest_value(request.manifest.clone())?;
    let analyses = embed_analyses(&mut manifest, resolved, files);
    let manifest_text = serde_json::to_string(&manifest).map_err(|error| {
        DocumentStoreError::schema_issue(
            "manifest",
            format!("project manifest is not serializable: {error}"),
        )
    })?;

    let assets = decode_assets(request.assets.as_ref(), MAX_TOTAL_UNCOMPRESSED)?;
    let take_stems =
        super::take_stems::embed_take_stems(request.assets.as_ref(), &manifest, resolved, files)?;
    let entries = ContainerEntries {
        manifest: manifest_text,
        songs: request.songs.clone(),
        sounds: assets.sounds,
        samples: [assets.samples, take_stems].concat(),
        pinned: assets.pinned,
        plugins: assets.plugins,
        plugin_states: assets.plugin_states,
        frozen: embed_frozen(request.assets.as_ref(), frozen)?,
        files: [embed_files(&manifest, resolved, files), analyses].concat(),
    };
    let bytes =
        write_project_entries(&entries).map_err(|error| DocumentStoreError::SerializeFailed {
            message: error.to_string(),
        })?;

    match open_project(&bytes) {
        Ok(_) => {}
        Err(error) => {
            return Err(DocumentStoreError::SelfValidation {
                message: format!("generated project container failed validation: {error}"),
            })
        }
    }

    if existing_is_unsupported(resolved) {
        return Err(DocumentStoreError::SelfValidation {
            message: "refusing to overwrite an unsupported or newer project file".into(),
        });
    }

    if let Some(expected) = &request.expected_fingerprint {
        match fingerprint_file(resolved) {
            Ok(current) if expected.matches(&current) => {}
            Ok(current) => {
                return Err(DocumentStoreError::ExternalConflict {
                    modified_at: current.modified_at,
                    size_bytes: current.size_bytes,
                    sha256: current.sha256,
                })
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                return Err(DocumentStoreError::TargetMissing {
                    message: "the project file was deleted or moved while it was open; \
                              save it to a new path with Save As"
                        .into(),
                })
            }
            Err(error) => return Err(DocumentStoreError::save_io(&error)),
        }
    }

    commit(resolved, &bytes).map_err(|error| DocumentStoreError::save_io(&error))?;

    let fingerprint =
        fingerprint_file(resolved).map_err(|error| DocumentStoreError::save_io(&error))?;

    Ok(SavedProject {
        path: resolved.to_string_lossy().into_owned(),
        size_bytes: bytes.len() as u64,
        revision: request.revision,
        fingerprint,
    })
}

#[derive(Debug)]
pub(crate) struct DecodedAssets {
    pub sounds: Vec<AssetEntry>,
    pub samples: Vec<AssetEntry>,
    pub pinned: Vec<AssetEntry>,
    pub plugins: Vec<AssetEntry>,
    pub plugin_states: Vec<AssetEntry>,
}

fn embed_files(
    manifest: &crate::format::project::manifest::ProjectManifest,
    resolved: &Path,
    files: &dyn WorkspaceBlobs,
) -> Vec<AssetEntry> {
    let mut embedded: Vec<AssetEntry> = Vec::new();
    let mut previous: Option<Option<Vec<u8>>> = None;

    for file in &manifest.files {
        let Some(entry) = file.entry() else {
            continue;
        };

        if embedded.iter().any(|asset| asset.name == entry) {
            continue;
        }

        let bytes = files.read(&file.sha256).ok().or_else(|| {
            let container = previous.get_or_insert_with(|| {
                read_binary_file(resolved, Some(MAX_ARCHIVE_BYTES as u64))
                    .ok()
                    .map(|(bytes, _)| bytes)
            });

            container.as_deref().and_then(|container| {
                crate::format::container::read_asset(
                    container,
                    &format!("{}{entry}", crate::format::container::FILES_PREFIX),
                )
                .ok()
            })
        });

        if let Some(bytes) = bytes.filter(|bytes| bytes.len() as u64 == file.size) {
            embedded.push(AssetEntry::new(entry, bytes));
        }
    }

    embedded
}

fn embed_analyses(
    manifest: &mut crate::format::project::manifest::ProjectManifest,
    resolved: &Path,
    files: &dyn WorkspaceBlobs,
) -> Vec<AssetEntry> {
    use crate::format::project::manifest::FileAnalysis;
    use crate::format::workspace_files::{type_for_media, ANALYSIS_SUFFIX};

    let version = nodaw_models::music::PIPELINE_VERSION;
    let mut embedded: Vec<AssetEntry> = Vec::new();
    let mut previous: Option<Option<Vec<u8>>> = None;

    for file in &mut manifest.files {
        file.analysis = None;

        if !type_for_media(&file.media_type).is_some_and(|file_type| file_type.is_audio()) {
            continue;
        }

        let entry = format!("{}{ANALYSIS_SUFFIX}", file.sha256);
        let bytes = files.analysis(&file.sha256).or_else(|| {
            let container = previous.get_or_insert_with(|| {
                read_binary_file(resolved, Some(MAX_ARCHIVE_BYTES as u64))
                    .ok()
                    .map(|(bytes, _)| bytes)
            });

            container
                .as_deref()
                .and_then(|container| {
                    crate::format::container::read_asset(
                        container,
                        &format!("{}{entry}", crate::format::container::FILES_PREFIX),
                    )
                    .ok()
                })
                .filter(|bytes| analysis_version(bytes) == Some(version))
        });

        if let Some(bytes) = bytes {
            file.analysis = Some(FileAnalysis { version });

            if !embedded.iter().any(|asset| asset.name == entry) {
                embedded.push(AssetEntry::new(entry, bytes));
            }
        }
    }

    embedded
}

fn analysis_version(bytes: &[u8]) -> Option<u32> {
    serde_json::from_slice::<serde_json::Value>(bytes)
        .ok()?
        .get("version")?
        .as_u64()
        .map(|version| version as u32)
}

fn embed_frozen(
    request: Option<&ProjectAssetsRequest>,
    frozen: &dyn FrozenStems,
) -> Result<Vec<AssetEntry>, DocumentStoreError> {
    let Some(request) = request else {
        return Ok(Vec::new());
    };

    if request.frozen.len() > MAX_FROZEN {
        return Err(DocumentStoreError::schema_issue(
            "assets",
            format!("more than {MAX_FROZEN} frozen stems"),
        ));
    }

    request
        .frozen
        .iter()
        .map(|stem| {
            let flac = frozen
                .flac(&stem.hash)
                .map_err(|message| DocumentStoreError::schema_issue("frozen", message))?;

            Ok(AssetEntry::new(format!("{}.flac", stem.hash), flac))
        })
        .collect()
}

pub(crate) fn decode_assets(
    request: Option<&ProjectAssetsRequest>,
    total_limit: usize,
) -> Result<DecodedAssets, DocumentStoreError> {
    let Some(assets) = request else {
        return Ok(DecodedAssets {
            sounds: Vec::new(),
            samples: Vec::new(),
            pinned: Vec::new(),
            plugins: Vec::new(),
            plugin_states: Vec::new(),
        });
    };

    for (count, limit, kind) in [
        (assets.sounds.len(), MAX_SOUNDS, "sound"),
        (assets.samples.len(), MAX_SAMPLES, "sample"),
        (assets.pinned.len(), MAX_PINNED, "pinned"),
        (assets.plugins.len(), MAX_PLUGIN_SOUNDS, "plugin sound"),
        (
            assets.plugin_states.len(),
            MAX_PLUGIN_STATES,
            "plugin state",
        ),
    ] {
        if count > limit {
            return Err(DocumentStoreError::schema_issue(
                "assets",
                format!("more than {limit} {kind} entries"),
            ));
        }
    }

    // Bound encoded lengths before decoding (4 base64 chars -> 3 bytes) so a hostile renderer cannot force huge allocations.
    let max_base64 = MAX_BINARY_ENTRY_BYTES / 3 * 4 + 4;
    let mut total = 0usize;

    for sound in &assets.sounds {
        if sound.text.len() > MAX_TEXT_ENTRY_BYTES {
            return Err(DocumentStoreError::schema_issue(
                "assets",
                format!("sound '{}' exceeds the text entry limit", sound.name),
            ));
        }

        total = total.saturating_add(sound.text.len());
    }

    for sound in &assets.plugins {
        if sound.text.len() > MAX_PLUGIN_SOUND_BYTES {
            return Err(DocumentStoreError::schema_issue(
                "assets",
                format!("plugin sound '{}' exceeds its size limit", sound.name),
            ));
        }

        total = total.saturating_add(sound.text.len());
    }

    let mut encoded_total = 0usize;

    for asset in assets
        .samples
        .iter()
        .chain(assets.pinned.iter())
        .chain(assets.plugin_states.iter())
    {
        if asset.base64.len() > max_base64 {
            return Err(DocumentStoreError::schema_issue(
                "assets",
                format!("'{}' exceeds the entry size limit", asset.name),
            ));
        }

        encoded_total = encoded_total.saturating_add(asset.base64.len());
    }

    if encoded_total / 4 * 3 > total_limit.saturating_sub(total) {
        return Err(DocumentStoreError::schema_issue(
            "assets",
            format!("assets exceed the {total_limit}-byte uncompressed total"),
        ));
    }

    let mut sounds = Vec::with_capacity(assets.sounds.len());
    let mut samples = Vec::with_capacity(assets.samples.len());
    let mut pinned = Vec::with_capacity(assets.pinned.len());
    let mut plugin_states = Vec::with_capacity(assets.plugin_states.len());
    let plugins = assets
        .plugins
        .iter()
        .map(|sound| AssetEntry::new(sound.name.clone(), sound.text.as_bytes().to_vec()))
        .collect();

    for sound in &assets.sounds {
        sounds.push(AssetEntry::new(
            sound.name.clone(),
            sound.text.as_bytes().to_vec(),
        ));
    }

    for (kind, source, target) in [
        ("samples", &assets.samples, &mut samples),
        ("pinned", &assets.pinned, &mut pinned),
        ("plugin state", &assets.plugin_states, &mut plugin_states),
    ] {
        for asset in source {
            let bytes = decode_binary_asset(kind, asset, &mut total, total_limit)?;
            target.push(AssetEntry::new(asset.name.clone(), bytes));
        }
    }

    Ok(DecodedAssets {
        sounds,
        samples,
        pinned,
        plugins,
        plugin_states,
    })
}

fn decode_binary_asset(
    kind: &str,
    asset: &BinaryAssetRequest,
    total: &mut usize,
    total_limit: usize,
) -> Result<Vec<u8>, DocumentStoreError> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(asset.base64.as_bytes())
        .map_err(|error| {
            DocumentStoreError::schema_issue(
                "assets",
                format!("{kind} '{}' is not valid base64: {error}", asset.name),
            )
        })?;

    if bytes.len() > MAX_BINARY_ENTRY_BYTES {
        return Err(DocumentStoreError::schema_issue(
            "assets",
            format!("{kind} '{}' exceeds the entry size limit", asset.name),
        ));
    }

    *total = total.saturating_add(bytes.len());

    if *total > total_limit {
        return Err(DocumentStoreError::schema_issue(
            "assets",
            format!("assets exceed the {total_limit}-byte uncompressed total"),
        ));
    }

    Ok(bytes)
}

fn existing_is_unsupported(resolved: &Path) -> bool {
    match read_binary_file(resolved, Some(MAX_ARCHIVE_BYTES as u64)) {
        Ok((bytes, _)) => open_project(&bytes).is_err(),
        Err(error) => error.kind() != std::io::ErrorKind::NotFound,
    }
}

#[cfg(test)]
mod tests {
    use base64::Engine as _;

    use super::*;
    use crate::persistence::project_store::TextAssetRequest;

    fn binary(name: &str, bytes: usize) -> BinaryAssetRequest {
        BinaryAssetRequest {
            name: name.into(),
            base64: base64::engine::general_purpose::STANDARD.encode(vec![7u8; bytes]),
        }
    }

    fn request(
        samples: Vec<BinaryAssetRequest>,
        pinned: Vec<BinaryAssetRequest>,
    ) -> ProjectAssetsRequest {
        ProjectAssetsRequest {
            sounds: vec![TextAssetRequest {
                name: "warm.sfz".into(),
                text: "x".repeat(10),
            }],
            samples,
            pinned,
            plugins: Vec::new(),
            plugin_states: Vec::new(),
            frozen: Vec::new(),
            takes: Vec::new(),
        }
    }

    #[test]
    fn decodes_a_batch_within_the_total_limit() {
        let decoded = decode_assets(
            Some(&request(
                vec![binary("a.wav", 8), binary("b.wav", 8)],
                vec![],
            )),
            64,
        )
        .unwrap();

        assert_eq!(decoded.sounds[0].bytes.len(), 10);
        assert_eq!(decoded.samples[0].bytes.len(), 8);
        assert_eq!(decoded.samples[1].bytes.len(), 8);
    }

    #[test]
    fn refuses_an_aggregate_batch_over_the_total_limit() {
        let error = decode_assets(
            Some(&request(
                vec![binary("a.wav", 8), binary("b.wav", 8)],
                vec![],
            )),
            20,
        )
        .unwrap_err();

        match error {
            DocumentStoreError::SchemaError { issues } => {
                assert!(
                    issues[0].message.contains("20-byte uncompressed total"),
                    "{issues:?}"
                );
            }
            other => panic!("unexpected error: {other:?}"),
        }
    }

    #[test]
    fn refuses_an_encoded_batch_that_cannot_fit_before_decoding() {
        let error = decode_assets(
            Some(&request(
                vec![binary("a.wav", 4096), binary("b.wav", 4096)],
                vec![],
            )),
            100,
        )
        .unwrap_err();

        match error {
            DocumentStoreError::SchemaError { issues } => {
                assert!(
                    issues[0].message.contains("uncompressed total"),
                    "{issues:?}"
                );
            }
            other => panic!("unexpected error: {other:?}"),
        }
    }
}

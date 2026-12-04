use crate::format::container::{
    read_asset, AssetDescriptor, SongEntry, PLUGINS_PREFIX, PLUGIN_STATES_PREFIX, SAMPLES_PREFIX,
    SOUNDS_PREFIX,
};
use crate::format::project::manifest::ProjectManifest;
use crate::persistence::document_store::DocumentStoreError;
use crate::persistence::fingerprint::FileFingerprint;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectSoundAsset {
    pub name: String,
    pub text: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedProjectPayload {
    pub manifest: ProjectManifest,
    pub songs: Vec<SongEntry>,
    pub sounds: Vec<ProjectSoundAsset>,
    pub samples: Vec<ProjectBinaryAsset>,
    pub plugins: Vec<ProjectSoundAsset>,
    pub plugin_states: Vec<ProjectBinaryAsset>,
}

pub trait FrozenStems {
    fn flac(&self, hash: &str) -> Result<Vec<u8>, String>;
    fn import(&self, hash: &str, flac: &[u8], frames: u64) -> Result<(), String>;
}

#[cfg(test)]
pub mod tests_support {
    pub fn analysis_json(sha256: &str) -> String {
        serde_json::json!({
            "version": nodaw_models::music::PIPELINE_VERSION, "sha256": sha256, "durationSeconds": 1.0, "sampleRate": 44100, "models": [],
            "grid": { "beats": [], "downbeats": [], "beatsPerBar": 4, "beatUnit": 4, "tempo": 120.0, "tempoCurve": [], "tempoStable": true, "firstDownbeat": 0.0 },
            "key": { "tonic": 0, "tonicName": "C", "mode": "major", "confidence": 0.5 },
            "chords": [], "notes": { "bass": [], "vocals": [], "other": [] }, "drums": [], "vocalActivity": [], "vocalContour": [],
            "lyrics": { "language": null, "segments": [], "note": "no vocals" }, "bars": [],
            "stems": { "drums": "", "bass": "", "other": "", "vocals": "", "vocalsClean": [] }, "vocalSeparation": "demucs"
        })
        .to_string()
    }
}

#[cfg(test)]
pub struct NoWorkspaceFiles;

#[cfg(test)]
impl crate::persistence::workspace_files::WorkspaceBlobs for NoWorkspaceFiles {
    fn read(&self, sha256: &str) -> Result<Vec<u8>, String> {
        Err(format!("file {sha256} is not here"))
    }

    fn put(&self, _sha256: &str, _bytes: &[u8]) -> Result<(), String> {
        Ok(())
    }
}

#[cfg(test)]
pub struct NoFrozenStems;

#[cfg(test)]
impl FrozenStems for NoFrozenStems {
    fn flac(&self, hash: &str) -> Result<Vec<u8>, String> {
        Err(format!("frozen stem {hash} cannot be embedded here"))
    }

    fn import(&self, _hash: &str, _flac: &[u8], _frames: u64) -> Result<(), String> {
        Ok(())
    }
}

pub(crate) fn read_plugin_assets(
    bytes: &[u8],
    sounds: &[AssetDescriptor],
    states: &[AssetDescriptor],
) -> Result<(Vec<ProjectSoundAsset>, Vec<ProjectBinaryAsset>), DocumentStoreError> {
    use base64::Engine as _;

    let read = |prefix: &str, name: &str| {
        read_asset(bytes, &format!("{prefix}{name}")).map_err(|error| DocumentStoreError::OpenIo {
            message: format!("cannot read '{prefix}{name}': {error}"),
        })
    };
    let mut texts = Vec::with_capacity(sounds.len());

    for sound in sounds {
        let text = String::from_utf8(read(PLUGINS_PREFIX, &sound.name)?).map_err(|_| {
            DocumentStoreError::OpenIo {
                message: format!("plugin sound '{}' is not UTF-8 text", sound.name),
            }
        })?;

        texts.push(ProjectSoundAsset {
            name: sound.name.clone(),
            text,
        });
    }

    let blobs = states
        .iter()
        .map(|state| {
            Ok(ProjectBinaryAsset {
                name: state.name.clone(),
                base64: base64::engine::general_purpose::STANDARD
                    .encode(read(PLUGIN_STATES_PREFIX, &state.name)?),
            })
        })
        .collect::<Result<_, DocumentStoreError>>()?;

    Ok((texts, blobs))
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectBinaryAsset {
    pub name: String,
    pub base64: String,
}

pub const OPENED_SAMPLE_PREFIXES: [&str; 4] = ["reference-", "gen-", "amp-", "cab-"];

pub(crate) fn read_project_samples(
    bytes: &[u8],
    descriptors: &[AssetDescriptor],
) -> Result<Vec<ProjectBinaryAsset>, DocumentStoreError> {
    use base64::Engine as _;

    descriptors
        .iter()
        .filter(|descriptor| {
            OPENED_SAMPLE_PREFIXES
                .iter()
                .any(|prefix| descriptor.name.starts_with(prefix))
        })
        .map(|descriptor| {
            let entry = format!("{SAMPLES_PREFIX}{}", descriptor.name);
            let content =
                read_asset(bytes, &entry).map_err(|error| DocumentStoreError::OpenIo {
                    message: format!("cannot read project sample '{entry}': {error}"),
                })?;

            Ok(ProjectBinaryAsset {
                name: descriptor.name.clone(),
                base64: base64::engine::general_purpose::STANDARD.encode(content),
            })
        })
        .collect()
}

pub(crate) fn read_project_sounds(
    bytes: &[u8],
    descriptors: &[AssetDescriptor],
) -> Result<Vec<ProjectSoundAsset>, DocumentStoreError> {
    let mut sounds = Vec::with_capacity(descriptors.len());

    for descriptor in descriptors {
        let entry = format!("{SOUNDS_PREFIX}{}", descriptor.name);
        let content = read_asset(bytes, &entry).map_err(|error| DocumentStoreError::OpenIo {
            message: format!("cannot read project sound '{entry}': {error}"),
        })?;
        let text = String::from_utf8(content).map_err(|_| DocumentStoreError::OpenIo {
            message: format!("project sound '{entry}' is not UTF-8 text"),
        })?;

        sounds.push(ProjectSoundAsset {
            name: descriptor.name.clone(),
            text,
        });
    }

    Ok(sounds)
}
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedProject {
    pub path: String,
    pub project: OpenedProjectPayload,
    pub fingerprint: FileFingerprint,
}
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SaveProjectRequest {
    pub path: String,
    pub revision: u64,
    pub manifest: serde_json::Value,
    pub songs: Vec<SongEntry>,
    #[serde(default)]
    pub assets: Option<ProjectAssetsRequest>,
    #[serde(default)]
    pub expected_fingerprint: Option<FileFingerprint>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProjectAssetsRequest {
    #[serde(default)]
    pub sounds: Vec<TextAssetRequest>,
    #[serde(default)]
    pub samples: Vec<BinaryAssetRequest>,
    #[serde(default)]
    pub pinned: Vec<BinaryAssetRequest>,
    #[serde(default)]
    pub plugins: Vec<TextAssetRequest>,
    #[serde(default)]
    pub plugin_states: Vec<BinaryAssetRequest>,
    #[serde(default)]
    pub frozen: Vec<FrozenAssetRequest>,
    #[serde(default)]
    pub takes: Vec<TakeStemAssetRequest>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TakeStemAssetRequest {
    pub sha256: String,
    pub stem: String,
    pub file: String,
    pub source_sha256: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FrozenAssetRequest {
    pub hash: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TextAssetRequest {
    pub name: String,
    pub text: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BinaryAssetRequest {
    pub name: String,
    pub base64: String,
}
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedProject {
    pub path: String,
    pub size_bytes: u64,
    pub revision: u64,
    pub fingerprint: FileFingerprint,
}
mod open;
mod repack;
mod save;
mod take_stems;
#[cfg(test)]
pub use open::open_project_file;
pub use open::open_project_file_with;
pub use repack::embed_frozen_stems;
pub(crate) use save::decode_assets;
pub use save::save_project_file;

#[cfg(test)]
mod tests;

use std::path::Path;

use nodaw_models::music::SongAnalysis;

use crate::filesystem::read_binary_file;
use crate::format::container::{read_asset, AssetEntry, FILES_PREFIX, SAMPLES_PREFIX};
use crate::format::project::manifest::ProjectManifest;
use crate::format::workspace_files::{is_sha256, sha256_hex, take_stem_sample, ANALYSIS_SUFFIX};
use crate::format::{MAX_ARCHIVE_BYTES, MAX_SAMPLES};
use crate::persistence::document_store::DocumentStoreError;
use crate::persistence::workspace_files::WorkspaceBlobs;

use super::ProjectAssetsRequest;

struct Previous<'a> {
    path: &'a Path,
    bytes: Option<Option<Vec<u8>>>,
}

impl Previous<'_> {
    fn entry(&mut self, name: &str) -> Option<Vec<u8>> {
        let path = self.path;
        let container = self.bytes.get_or_insert_with(|| {
            read_binary_file(path, Some(MAX_ARCHIVE_BYTES as u64))
                .ok()
                .map(|(bytes, _)| bytes)
        });

        container
            .as_deref()
            .and_then(|container| read_asset(container, name).ok())
    }
}

pub(super) fn embed_take_stems(
    request: Option<&ProjectAssetsRequest>,
    manifest: &ProjectManifest,
    resolved: &Path,
    files: &dyn WorkspaceBlobs,
) -> Result<Vec<AssetEntry>, DocumentStoreError> {
    let Some(request) = request else {
        return Ok(Vec::new());
    };

    if request.takes.len() > MAX_SAMPLES {
        return Err(DocumentStoreError::schema_issue(
            "assets",
            format!("more than {MAX_SAMPLES} take stems"),
        ));
    }

    let mut previous = Previous {
        path: resolved,
        bytes: None,
    };
    let mut embedded: Vec<AssetEntry> = Vec::new();

    for stem in &request.takes {
        let take = manifest
            .files
            .iter()
            .find(|file| file.sha256 == stem.sha256);

        if take.is_none() || !nodaw_models::music::SOURCES.contains(&stem.stem.as_str()) {
            return Err(DocumentStoreError::schema_issue(
                "assets",
                format!("`{}` is not a stem of a take in the project", stem.stem),
            ));
        }

        let analysis = analysis(&stem.sha256, files, &mut previous);
        let permitted =
            candidates(&stem.stem, analysis.as_ref())
                .into_iter()
                .any(|(file, hash)| {
                    file == stem.file
                        && hash
                            .as_deref()
                            .is_none_or(|hash| hash == stem.source_sha256)
                });

        if !permitted || !is_sha256(&stem.source_sha256) {
            return Err(DocumentStoreError::schema_issue(
                "assets",
                "the selected take source does not match its analysis",
            ));
        }

        let name = take_stem_sample(&stem.sha256, &stem.file);

        if embedded.iter().any(|asset| asset.name == name) {
            continue;
        }

        let matches = |bytes: &Vec<u8>| sha256_hex(bytes) == stem.source_sha256;
        let bytes = files
            .stem(&stem.sha256, &stem.file)
            .filter(matches)
            .or_else(|| {
                previous
                    .entry(&format!("{SAMPLES_PREFIX}{name}"))
                    .filter(matches)
            });

        let Some(bytes) = bytes else {
            let name = take.map_or(stem.sha256.as_str(), |take| take.name.as_str());

            log::warn!(
                "the {} of {name} are not on this computer nor in the project file; the save leaves them out",
                stem.stem
            );

            continue;
        };

        embedded.push(AssetEntry::new(name, bytes));
    }

    Ok(embedded)
}

fn analysis(
    sha256: &str,
    files: &dyn WorkspaceBlobs,
    previous: &mut Previous,
) -> Option<SongAnalysis> {
    files
        .analysis(sha256)
        .or_else(|| previous.entry(&format!("{FILES_PREFIX}{sha256}{ANALYSIS_SUFFIX}")))
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
}

fn candidates(stem: &str, analysis: Option<&SongAnalysis>) -> Vec<(String, Option<String>)> {
    let Some(analysis) = analysis else {
        return vec![(format!("{stem}.flac"), None)];
    };
    let files = &analysis.stems;
    let fast = match stem {
        "drums" => &files.drums,
        "bass" => &files.bass,
        "other" => &files.other,
        _ => &files.vocals,
    };
    let mut candidates = vec![(
        format!("{stem}.flac"),
        Some(fast.clone()).filter(|hash| !hash.is_empty()),
    )];

    if stem == "vocals" {
        candidates.extend(files.vocals_clean.iter().map(|region| {
            (
                crate::models::clean_vocal_file_name(region),
                Some(region.sha256.clone()),
            )
        }));
    }

    candidates
}

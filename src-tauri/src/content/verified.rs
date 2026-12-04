use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use sha2::{Digest, Sha256};

use super::manifest::validate_relative_path;
use super::store::ContentStore;

static VERIFIED: Mutex<Option<(PathBuf, HashMap<String, String>)>> = Mutex::new(None);

pub fn verify_remembered(store: &ContentStore, root: &Path, id: &str) -> Result<bool, String> {
    let fingerprint = fingerprint(store, id)?;

    if remembered(root).get(id) == Some(&fingerprint) {
        return Ok(true);
    }

    let valid = store.verify(id)?.valid;

    if valid {
        let mut records = remembered(root);

        records.insert(id.to_owned(), fingerprint);
        write_records(root, &records);
        *VERIFIED
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner) =
            Some((root.to_path_buf(), records));
    }

    Ok(valid)
}

fn fingerprint(store: &ContentStore, id: &str) -> Result<String, String> {
    let directory = store.pack_directory(id)?;
    let manifest = store.read_manifest(&directory)?;
    let mut hasher = Sha256::new();

    hasher.update(manifest.revision.as_deref().unwrap_or("").as_bytes());

    for file in &manifest.files {
        let path = directory.join(validate_relative_path(&file.path)?);
        let stamp = std::fs::metadata(&path).ok().map(|metadata| {
            let modified = metadata
                .modified()
                .ok()
                .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
                .map_or(0, |since| since.as_nanos());

            (metadata.len(), modified)
        });

        hasher.update(file.path.as_bytes());
        hasher.update(format!("{stamp:?}").as_bytes());
    }

    Ok(format!("{:x}", hasher.finalize()))
}

fn remembered(root: &Path) -> HashMap<String, String> {
    let mut verified = VERIFIED
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);

    if verified.as_ref().is_none_or(|(known, _)| known != root) {
        let records = std::fs::read(record_file(root))
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default();

        *verified = Some((root.to_path_buf(), records));
    }

    verified
        .as_ref()
        .map(|(_, records)| records.clone())
        .unwrap_or_default()
}

fn record_file(root: &Path) -> PathBuf {
    let name = "content-verified.json";

    root.parent()
        .map_or_else(|| root.join(name), |parent| parent.join(name))
}

fn write_records(root: &Path, records: &HashMap<String, String>) {
    if let Ok(json) = serde_json::to_vec(records) {
        let _ = crate::filesystem::atomic_write(&record_file(root), &json);
    }
}

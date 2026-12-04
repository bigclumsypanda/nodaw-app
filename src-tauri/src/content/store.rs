use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use serde::Serialize;
use sha2::{Digest, Sha256};

use super::diagnostics::PackDiagnostics;
use super::library::listing::{library_root, LibraryListing};
use super::manifest::{
    is_audio_reference, runnable_models, validate_id, validate_relative_path, PackGear,
    PackInstrument, PackLicense, PackManifest, PackModel, MAX_MANIFEST_BYTES, PACK_MANIFEST_FILE,
};
use super::withdrawn;

static NONCE: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ContentPackSummary {
    pub id: String,
    pub name: String,
    pub version: String,
    pub revision: Option<String>,
    pub hash: String,
    pub license: Option<PackLicense>,
    pub instruments: Vec<PackInstrument>,
    pub models: Vec<PackModel>,
    pub gear: Vec<PackGear>,
    pub file_count: usize,
    pub bytes_total: u64,
    pub path: String,
    pub error: Option<String>,
    pub warnings: Vec<String>,
    pub origin: Option<String>,
    pub library: Option<LibrarySummary>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibrarySummary {
    pub path: String,
    pub format: String,
    pub missing: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ContentVerifyIssue {
    pub path: String,
    pub state: String,
    pub expected: String,
    pub actual: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ContentVerifyResult {
    pub id: String,
    pub valid: bool,
    pub checked: usize,
    pub issues: Vec<ContentVerifyIssue>,
}

pub struct ContentStore {
    root: PathBuf,
}

impl ContentStore {
    pub fn new(root: PathBuf) -> Self {
        Self { root }
    }

    pub fn ensure_root(&self) -> Result<(), String> {
        fs::create_dir_all(&self.root).map_err(|error| {
            format!(
                "cannot create the content directory {}: {error}",
                self.root.display()
            )
        })?;

        let entries = match fs::read_dir(&self.root) {
            Ok(entries) => entries,
            Err(_) => return Ok(()),
        };

        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();

            // A library import may be running: only an `.importing-` folder older than a day is a leftover.
            let stale_import = name.starts_with(".importing-")
                && entry
                    .metadata()
                    .and_then(|metadata| metadata.modified())
                    .ok()
                    .and_then(|modified| modified.elapsed().ok())
                    .is_some_and(|age| age.as_secs() > 24 * 60 * 60);

            if !name.starts_with(".staging-") && !name.starts_with(".trash-") && !stale_import {
                continue;
            }

            if entry.file_type().map(|kind| kind.is_dir()).unwrap_or(false) {
                let _ = fs::remove_dir_all(entry.path());
            }
        }

        Ok(())
    }

    pub fn validate_source(&self, source: &Path) -> Result<PackManifest, String> {
        let canonical = canonical_directory(source)?;
        let manifest = self.read_manifest(&canonical)?;

        if manifest.is_user() {
            return Err("this pack was made of someone's own sample library; add the library itself under Your sample libraries".into());
        }

        let listed: std::collections::BTreeSet<&str> = manifest
            .files
            .iter()
            .map(|file| file.path.as_str())
            .collect();

        for file in &manifest.files {
            let relative = validate_relative_path(&file.path)?;
            let resolved = resolve_file(&canonical, &relative)?;
            let metadata = fs::metadata(&resolved)
                .map_err(|error| format!("cannot read `{}`: {error}", resolved.display()))?;

            if metadata.len() != file.bytes {
                return Err(format!(
                    "file `{}` has {} bytes; the manifest says {}",
                    file.path,
                    metadata.len(),
                    file.bytes
                ));
            }

            if !file.path.ends_with(".sfz") {
                continue;
            }

            let references =
                nodaw_dsp::sampler::sfz_refs::scan_sfz_references(&canonical, &resolved)?;

            for reference in references.samples.iter().chain(references.includes.iter()) {
                if !listed.contains(reference.as_str()) {
                    return Err(format!(
                        "SFZ reference `{reference}` in `{}` is not listed in the manifest",
                        file.path
                    ));
                }
            }

            for sample in &references.samples {
                if !is_audio_reference(sample) {
                    return Err(format!(
                        "SFZ sample `{sample}` in `{}` is not an audio file",
                        file.path
                    ));
                }
            }
        }

        Ok(manifest)
    }

    pub fn list(&self) -> Result<Vec<ContentPackSummary>, String> {
        let entries = match fs::read_dir(&self.root) {
            Ok(entries) => entries,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
            Err(error) => {
                return Err(format!(
                    "cannot read the content directory {}: {error}",
                    self.root.display()
                ))
            }
        };

        let mut summaries = Vec::new();

        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();

            if name.starts_with('.') {
                continue;
            }

            let Ok(file_type) = entry.file_type() else {
                continue;
            };

            if !file_type.is_dir() || file_type.is_symlink() {
                continue;
            }

            if withdrawn::retire(&self.root, &name) {
                continue;
            }

            summaries.push(self.summary_for(&entry.path()));
        }

        summaries.sort_by(|left, right| left.id.cmp(&right.id));

        Ok(summaries)
    }

    #[cfg(test)]
    pub fn install(&self, source: &Path) -> Result<ContentPackSummary, String> {
        self.install_with_progress(source, &mut |_, _| {})
    }

    pub fn install_with_progress(
        &self,
        source: &Path,
        progress: &mut dyn FnMut(usize, usize),
    ) -> Result<ContentPackSummary, String> {
        let manifest = self.validate_source(source)?;
        let canonical = canonical_directory(source)?;

        self.ensure_root()?;

        let destination = self.root.join(&manifest.id);

        if let Ok(metadata) = fs::symlink_metadata(&destination) {
            if metadata.file_type().is_symlink() || !metadata.file_type().is_dir() {
                return Err(format!(
                    "content directory entry `{}` is not a directory",
                    manifest.id
                ));
            }
        }

        let staging = self
            .root
            .join(format!(".staging-{}-{}", manifest.id, nonce()));
        let trash = self
            .root
            .join(format!(".trash-{}-{}", manifest.id, nonce()));

        if staging.exists() {
            fs::remove_dir_all(&staging)
                .map_err(|error| format!("cannot clean an earlier install: {error}"))?;
        }

        fs::create_dir_all(&staging)
            .map_err(|error| format!("cannot create the staging directory: {error}"))?;

        let result = self.copy_pack(&canonical, &staging, &manifest, progress);

        if let Err(error) = result {
            let _ = fs::remove_dir_all(&staging);

            return Err(error);
        }

        if destination.exists() {
            fs::rename(&destination, &trash)
                .map_err(|error| format!("cannot replace the installed pack: {error}"))?;
        }

        if let Err(error) = fs::rename(&staging, &destination) {
            if trash.exists() {
                let _ = fs::rename(&trash, &destination);
            }

            let _ = fs::remove_dir_all(&staging);

            return Err(format!("cannot move the pack into place: {error}"));
        }

        if trash.exists() {
            let _ = fs::remove_dir_all(&trash);
        }

        PackDiagnostics::refresh(&self.root, &destination, &manifest);

        Ok(self.summary_for(&destination))
    }

    pub fn remove(&self, id: &str) -> Result<(), String> {
        validate_id(id, "pack id")?;

        let destination = self.root.join(id);
        let metadata = fs::symlink_metadata(&destination)
            .map_err(|error| format!("pack `{id}` is not installed: {error}"))?;

        if metadata.file_type().is_symlink() || !metadata.file_type().is_dir() {
            return Err(format!("content directory entry `{id}` is not a directory"));
        }

        fs::remove_dir_all(&destination)
            .map_err(|error| format!("cannot remove pack `{id}`: {error}"))
    }

    pub fn verify(&self, id: &str) -> Result<ContentVerifyResult, String> {
        self.verify_with_progress(id, &mut |_, _| {})
    }

    pub fn verify_with_progress(
        &self,
        id: &str,
        progress: &mut dyn FnMut(usize, usize),
    ) -> Result<ContentVerifyResult, String> {
        let directory = self.pack_directory(id)?;
        let manifest = self.read_manifest(&directory)?;
        let mut issues = Vec::new();
        let mut checked = 0usize;

        let total = manifest.files.len();

        for file in &manifest.files {
            checked += 1;
            progress(checked, total);

            let relative = validate_relative_path(&file.path)?;
            let resolved = match resolve_file(&directory, &relative) {
                Ok(path) => path,
                Err(_) => {
                    issues.push(ContentVerifyIssue {
                        path: file.path.clone(),
                        state: "missing".into(),
                        expected: file.sha256.clone(),
                        actual: String::new(),
                    });

                    continue;
                }
            };

            let (hash, bytes) = hash_file(&resolved)?;

            if bytes != file.bytes {
                issues.push(ContentVerifyIssue {
                    path: file.path.clone(),
                    state: "size".into(),
                    expected: file.bytes.to_string(),
                    actual: bytes.to_string(),
                });

                continue;
            }

            if hash != file.sha256 {
                issues.push(ContentVerifyIssue {
                    path: file.path.clone(),
                    state: "hash".into(),
                    expected: file.sha256.clone(),
                    actual: hash,
                });
            }
        }

        if let Some(library) = &manifest.library {
            verify_library(&directory, library, &mut issues, &mut checked)?;
        }

        PackDiagnostics::refresh(&self.root, &directory, &manifest);

        Ok(ContentVerifyResult {
            id: manifest.id.clone(),
            valid: issues.is_empty(),
            checked,
            issues,
        })
    }

    pub fn summary(&self, id: &str) -> Result<ContentPackSummary, String> {
        Ok(self.summary_for(&self.pack_directory(id)?))
    }

    pub(crate) fn pack_directory(&self, id: &str) -> Result<PathBuf, String> {
        validate_id(id, "pack id")?;

        let directory = self.root.join(id);
        let metadata = fs::symlink_metadata(&directory)
            .map_err(|error| format!("pack `{id}` is not installed: {error}"))?;

        if metadata.file_type().is_symlink() || !metadata.file_type().is_dir() {
            return Err(format!("content directory entry `{id}` is not a directory"));
        }

        Ok(dunce::canonicalize(&directory).unwrap_or(directory))
    }

    pub(crate) fn read_manifest(&self, directory: &Path) -> Result<PackManifest, String> {
        let path = directory.join(PACK_MANIFEST_FILE);
        let metadata = fs::symlink_metadata(&path)
            .map_err(|error| format!("cannot read {}: {error}", path.display()))?;

        if metadata.file_type().is_symlink() || !metadata.file_type().is_file() {
            return Err(format!("{} is not a regular file", path.display()));
        }

        if metadata.len() > MAX_MANIFEST_BYTES {
            return Err(format!(
                "{} is larger than the manifest cap",
                path.display()
            ));
        }

        let text = fs::read_to_string(&path)
            .map_err(|error| format!("cannot read {}: {error}", path.display()))?;

        PackManifest::parse(&text)
    }

    fn copy_pack(
        &self,
        source: &Path,
        staging: &Path,
        manifest: &PackManifest,
        progress: &mut dyn FnMut(usize, usize),
    ) -> Result<(), String> {
        let total = manifest.files.len();

        for (index, file) in manifest.files.iter().enumerate() {
            progress(index + 1, total);

            let relative = validate_relative_path(&file.path)?;
            let from = resolve_file(source, &relative)?;
            let to = staging.join(&relative);

            if let Some(parent) = to.parent() {
                fs::create_dir_all(parent)
                    .map_err(|error| format!("cannot create {}: {error}", parent.display()))?;
            }

            copy_verified(&from, &to, &file.sha256, file.bytes)?;
        }

        let canonical = manifest.canonical_text()?;

        fs::write(staging.join(PACK_MANIFEST_FILE), canonical)
            .map_err(|error| format!("cannot write the installed manifest: {error}"))?;

        Ok(())
    }

    fn summary_for(&self, directory: &Path) -> ContentPackSummary {
        let fallback_id = directory
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default();

        match self.read_manifest(directory).and_then(|manifest| {
            let hash = manifest.pack_hash()?;

            Ok((manifest, hash))
        }) {
            Ok((manifest, hash)) => ContentPackSummary {
                warnings: PackDiagnostics::stored(directory, &hash),
                id: manifest.id.clone(),
                name: manifest.name.clone(),
                version: manifest.version.clone(),
                revision: manifest.revision.clone(),
                hash,
                license: Some(manifest.license.clone()),
                instruments: manifest.instruments.clone(),
                models: runnable_models(&manifest.models, &nodaw_models::runtime::available),
                gear: manifest.gear.clone(),
                file_count: manifest.files.len(),
                bytes_total: manifest.files.iter().map(|file| file.bytes).sum(),
                path: directory.to_string_lossy().into_owned(),
                error: None,
                origin: manifest.origin.clone(),
                library: manifest.library.as_ref().map(|library| LibrarySummary {
                    path: library.path.clone(),
                    format: library.format.clone(),
                    missing: !library_root(directory, library).is_dir(),
                }),
            },
            Err(error) => ContentPackSummary {
                id: fallback_id,
                name: String::new(),
                version: String::new(),
                revision: None,
                hash: String::new(),
                license: None,
                instruments: Vec::new(),
                models: Vec::new(),
                gear: Vec::new(),
                file_count: 0,
                bytes_total: 0,
                path: directory.to_string_lossy().into_owned(),
                error: Some(error),
                warnings: Vec::new(),
                origin: None,
                library: None,
            },
        }
    }
}

fn verify_library(
    pack: &Path,
    library: &super::manifest::PackLibrary,
    issues: &mut Vec<ContentVerifyIssue>,
    checked: &mut usize,
) -> Result<(), String> {
    let root = dunce::canonicalize(library_root(pack, library)).ok();

    for file in LibraryListing::read(pack)?.files {
        *checked += 1;

        let path = format!("{}{}", super::manifest::LIBRARY_PATH_PREFIX, file.path);
        let size = root
            .as_deref()
            .and_then(|root| super::library::listing::listed_size(root, &file));

        match size {
            Some(bytes) if bytes == file.bytes => {}
            Some(bytes) => issues.push(ContentVerifyIssue {
                path,
                state: "size".into(),
                expected: file.bytes.to_string(),
                actual: bytes.to_string(),
            }),
            None => issues.push(ContentVerifyIssue {
                path,
                state: "missing".into(),
                expected: file.bytes.to_string(),
                actual: String::new(),
            }),
        }
    }

    Ok(())
}

fn canonical_directory(source: &Path) -> Result<PathBuf, String> {
    let metadata = fs::symlink_metadata(source)
        .map_err(|error| format!("cannot read {}: {error}", source.display()))?;

    if metadata.file_type().is_symlink() || !metadata.file_type().is_dir() {
        return Err(format!("{} is not a directory", source.display()));
    }

    dunce::canonicalize(source)
        .map_err(|error| format!("cannot resolve {}: {error}", source.display()))
}

fn resolve_file(root: &Path, relative: &Path) -> Result<PathBuf, String> {
    let joined = root.join(relative);
    let metadata = fs::symlink_metadata(&joined)
        .map_err(|error| format!("cannot read {}: {error}", joined.display()))?;

    if metadata.file_type().is_symlink() || !metadata.file_type().is_file() {
        return Err(format!("{} is not a regular file", joined.display()));
    }

    let canonical = dunce::canonicalize(&joined)
        .map_err(|error| format!("cannot resolve {}: {error}", joined.display()))?;

    if !canonical.starts_with(root) {
        return Err(format!("{} escapes the pack root", relative.display()));
    }

    Ok(canonical)
}

fn copy_verified(
    source: &Path,
    destination: &Path,
    expected_hash: &str,
    expected_bytes: u64,
) -> Result<(), String> {
    let mut input = fs::File::open(source)
        .map_err(|error| format!("cannot read {}: {error}", source.display()))?;
    let mut output = fs::File::create(destination)
        .map_err(|error| format!("cannot write {}: {error}", destination.display()))?;
    let mut hasher = Sha256::new();
    let mut buffer = [0u8; 64 * 1024];
    let mut total = 0u64;
    // Read at most one byte past the declared size so a manifest lying about a huge file cannot fill the disk.
    let mut remaining = expected_bytes.saturating_add(1);

    while remaining > 0 {
        let chunk = buffer.len().min(remaining as usize);
        let read = input
            .read(&mut buffer[..chunk])
            .map_err(|error| format!("cannot read {}: {error}", source.display()))?;

        if read == 0 {
            break;
        }

        output
            .write_all(&buffer[..read])
            .map_err(|error| format!("cannot write {}: {error}", destination.display()))?;
        hasher.update(&buffer[..read]);
        total += read as u64;
        remaining -= read as u64;
    }

    if total != expected_bytes {
        return Err(format!(
            "file `{}` has {total} bytes; the manifest says {expected_bytes}",
            source.display()
        ));
    }

    if format!("{:x}", hasher.finalize()) != expected_hash {
        return Err(format!(
            "file `{}` does not match the sha256 in the manifest",
            source.display()
        ));
    }

    Ok(())
}

fn hash_file(path: &Path) -> Result<(String, u64), String> {
    let mut file =
        fs::File::open(path).map_err(|error| format!("cannot read {}: {error}", path.display()))?;
    let mut hasher = Sha256::new();
    let mut buffer = [0u8; 64 * 1024];
    let mut total = 0u64;

    loop {
        let read = file
            .read(&mut buffer)
            .map_err(|error| format!("cannot read {}: {error}", path.display()))?;

        if read == 0 {
            break;
        }

        hasher.update(&buffer[..read]);
        total += read as u64;
    }

    Ok((format!("{:x}", hasher.finalize()), total))
}

fn nonce() -> String {
    let counter = NONCE.fetch_add(1, Ordering::Relaxed);
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or_default();

    format!("{}-{counter}-{nanos}", std::process::id())
}

#[cfg(test)]
mod tests;

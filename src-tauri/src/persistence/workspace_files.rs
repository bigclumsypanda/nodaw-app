use std::path::{Path, PathBuf};
use std::sync::{Arc, OnceLock};
use std::time::{Duration, SystemTime};

use serde::Serialize;

use nodaw_models::music::analysis::CleanVocalRegion;

use crate::filesystem::{atomic_write, ensure_directory, read_binary_file};
use crate::format::workspace_files::{is_sha256, is_take_stem_file, sha256_hex, type_for_name};
use crate::format::{MAX_ANALYSIS_BYTES, MAX_BINARY_ENTRY_BYTES, MAX_WORKSPACE_FILE_BYTES};

const MAX_CLEAN_REGIONS: usize = 512;

const UNUSED_FOR: Duration = Duration::from_secs(60 * 24 * 3600);

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredWorkspaceFile {
    pub name: String,
    pub media_type: String,
    pub size: u64,
    pub sha256: String,
}

pub trait WorkspaceBlobs {
    fn read(&self, sha256: &str) -> Result<Vec<u8>, String>;
    fn put(&self, sha256: &str, bytes: &[u8]) -> Result<(), String>;
    fn analysis(&self, _sha256: &str) -> Option<Vec<u8>> {
        None
    }
    fn put_analysis(&self, _sha256: &str, _bytes: &[u8]) -> Result<(), String> {
        Ok(())
    }
    fn stem(&self, _sha256: &str, _file: &str) -> Option<Vec<u8>> {
        None
    }
    fn put_stem(&self, _sha256: &str, _file: &str, _bytes: &[u8]) -> Result<(), String> {
        Ok(())
    }
}

pub struct WorkspaceFileStore {
    dir: PathBuf,
}

static STORE: OnceLock<Arc<WorkspaceFileStore>> = OnceLock::new();

pub fn init_workspace_file_store(data_dir: &Path) {
    let store = Arc::new(WorkspaceFileStore::new(data_dir));

    if STORE.set(store.clone()).is_ok() {
        std::thread::spawn(move || store.prune(UNUSED_FOR));
    }
}

pub fn workspace_file_store() -> Arc<WorkspaceFileStore> {
    STORE
        .get_or_init(|| {
            Arc::new(WorkspaceFileStore::new(
                &std::env::temp_dir().join("nodaw-data"),
            ))
        })
        .clone()
}

impl WorkspaceFileStore {
    pub fn new(data_dir: &Path) -> Self {
        Self {
            dir: data_dir.join("workspace-files"),
        }
    }

    pub fn import(&self, name: &str, bytes: &[u8]) -> Result<StoredWorkspaceFile, String> {
        let name = display_name(name);
        let file_type = type_for_name(&name)
            .ok_or_else(|| format!("{name}: this file type is not supported"))?;

        if bytes.is_empty() {
            return Err(format!("{name}: the file is empty"));
        }

        if bytes.len() > file_type.max_bytes() {
            return Err(format!(
                "{name}: .{} files up to {} MB can be added",
                file_type.extension,
                file_type.max_bytes() / (1024 * 1024)
            ));
        }

        if !file_type.matches(bytes) {
            return Err(format!(
                "{name}: the content is not a .{} file",
                file_type.extension
            ));
        }

        let sha256 = sha256_hex(bytes);

        self.put(&sha256, bytes)?;

        Ok(StoredWorkspaceFile {
            name,
            media_type: file_type.media_type.to_string(),
            size: bytes.len() as u64,
            sha256,
        })
    }

    pub fn path(&self, sha256: &str) -> Option<PathBuf> {
        is_sha256(sha256).then(|| self.dir.join(sha256))
    }

    pub fn derived(&self, sha256: &str) -> Option<PathBuf> {
        is_sha256(sha256).then(|| self.dir.join("derived").join(sha256))
    }

    pub fn write_analysis(&self, sha256: &str, version: u32, json: &[u8]) -> Result<(), String> {
        let dir = self
            .derived(sha256)
            .ok_or_else(|| format!("`{sha256}` is not a file hash"))?;

        ensure_directory(&dir).map_err(|error| error.to_string())?;
        atomic_write(&dir.join(format!("analysis.v{version}.json")), json)
            .map_err(|error| error.to_string())
    }

    pub fn kept_clean_regions(&self, sha256: &str) -> Option<(Vec<CleanVocalRegion>, String)> {
        self.analysis(sha256)
            .and_then(|bytes| {
                serde_json::from_slice::<nodaw_models::music::SongAnalysis>(&bytes).ok()
            })
            .map(|current| (current.stems.vocals_clean, current.vocal_separation))
            .or_else(|| self.earlier_clean_regions(sha256))
    }

    fn earlier_clean_regions(&self, sha256: &str) -> Option<(Vec<CleanVocalRegion>, String)> {
        #[derive(serde::Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct Earlier {
            sha256: String,
            stems: EarlierStems,
            vocal_separation: String,
        }

        #[derive(serde::Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct EarlierStems {
            vocals_clean: Vec<CleanVocalRegion>,
        }

        let dir = self.derived(sha256)?;

        (1..nodaw_models::music::PIPELINE_VERSION)
            .rev()
            .find_map(|version| {
                let path = dir.join(format!("analysis.v{version}.json"));
                let (bytes, _) = read_binary_file(&path, Some(MAX_ANALYSIS_BYTES as u64)).ok()?;
                let earlier = serde_json::from_slice::<Earlier>(&bytes).ok()?;
                let sound = earlier.sha256 == sha256
                    && earlier.stems.vocals_clean.len() <= MAX_CLEAN_REGIONS
                    && earlier.stems.vocals_clean.iter().all(|region| {
                        region.start.is_finite()
                            && region.end > region.start
                            && is_sha256(&region.sha256)
                            && region.model.chars().count() <= 128
                    });

                (sound && !earlier.stems.vocals_clean.is_empty())
                    .then_some((earlier.stems.vocals_clean, earlier.vocal_separation))
            })
    }

    pub fn prune(&self, age: Duration) {
        let cutoff = SystemTime::now()
            .checked_sub(age)
            .unwrap_or(SystemTime::UNIX_EPOCH);
        let old = |path: &Path| {
            std::fs::metadata(path)
                .and_then(|metadata| metadata.modified())
                .is_ok_and(|modified| modified < cutoff)
        };

        if let Ok(entries) = std::fs::read_dir(&self.dir) {
            for entry in entries.flatten() {
                if entry.path().is_file() && old(&entry.path()) {
                    let _ = std::fs::remove_file(entry.path());
                }
            }
        }

        if let Ok(entries) = std::fs::read_dir(self.dir.join("derived")) {
            for entry in entries.flatten() {
                let orphan = !self.dir.join(entry.file_name()).is_file();

                if orphan || old(&entry.path()) {
                    let _ = std::fs::remove_dir_all(entry.path());
                }
            }
        }
    }

    fn touch(path: &Path) {
        if path.is_dir() {
            let _ = std::fs::File::open(path).and_then(|dir| dir.set_modified(SystemTime::now()));

            return;
        }

        if let Ok(file) = std::fs::File::options().write(true).open(path) {
            let _ = file.set_modified(SystemTime::now());
        }
    }
}

impl WorkspaceBlobs for WorkspaceFileStore {
    fn read(&self, sha256: &str) -> Result<Vec<u8>, String> {
        let path = self
            .path(sha256)
            .ok_or_else(|| format!("`{sha256}` is not a file hash"))?;
        let (bytes, _) = read_binary_file(&path, Some(MAX_WORKSPACE_FILE_BYTES as u64))
            .map_err(|_| format!("file {sha256} is not on this computer"))?;

        Self::touch(&path);

        Ok(bytes)
    }

    fn put(&self, sha256: &str, bytes: &[u8]) -> Result<(), String> {
        let path = self
            .path(sha256)
            .ok_or_else(|| format!("`{sha256}` is not a file hash"))?;
        let held =
            std::fs::metadata(&path).is_ok_and(|metadata| metadata.len() == bytes.len() as u64);

        if held {
            Self::touch(&path);

            return Ok(());
        }

        ensure_directory(&self.dir).map_err(|error| error.to_string())?;
        atomic_write(&path, bytes).map_err(|error| error.to_string())
    }

    fn analysis(&self, sha256: &str) -> Option<Vec<u8>> {
        let dir = self.derived(sha256)?;
        let path = dir.join(format!(
            "analysis.v{}.json",
            nodaw_models::music::PIPELINE_VERSION
        ));
        let (bytes, _) = read_binary_file(&path, Some(MAX_ANALYSIS_BYTES as u64)).ok()?;

        serde_json::from_slice::<nodaw_models::music::SongAnalysis>(&bytes)
            .ok()?
            .validate(sha256)
            .ok()?;
        Self::touch(&path);
        Self::touch(&dir);

        Some(bytes)
    }

    fn put_analysis(&self, sha256: &str, bytes: &[u8]) -> Result<(), String> {
        #[derive(serde::Deserialize)]
        struct Identity {
            version: u32,
            sha256: String,
        }

        let identity: Identity =
            serde_json::from_slice(bytes).map_err(|error| error.to_string())?;

        if identity.version != nodaw_models::music::PIPELINE_VERSION {
            return if identity.version < nodaw_models::music::PIPELINE_VERSION
                && identity.sha256 == sha256
            {
                self.write_analysis(sha256, identity.version, bytes)
            } else {
                Ok(())
            };
        }

        let analysis: nodaw_models::music::SongAnalysis =
            serde_json::from_slice(bytes).map_err(|error| error.to_string())?;

        analysis.validate(sha256)?;
        self.write_analysis(sha256, analysis.version, bytes)
    }

    fn stem(&self, sha256: &str, file: &str) -> Option<Vec<u8>> {
        if !is_take_stem_file(file) {
            return None;
        }

        let dir = self.derived(sha256)?;
        let (bytes, _) =
            read_binary_file(&dir.join(file), Some(MAX_BINARY_ENTRY_BYTES as u64)).ok()?;

        Self::touch(&dir);

        Some(bytes)
    }

    fn put_stem(&self, sha256: &str, file: &str, bytes: &[u8]) -> Result<(), String> {
        if !is_take_stem_file(file) || !bytes.starts_with(b"fLaC") {
            return Err(format!("`{file}` is not a stem of a take"));
        }

        let dir = self
            .derived(sha256)
            .ok_or_else(|| format!("`{sha256}` is not a file hash"))?;
        let path = dir.join(file);

        if path.is_file() {
            return Ok(());
        }

        ensure_directory(&dir).map_err(|error| error.to_string())?;
        atomic_write(&path, bytes).map_err(|error| error.to_string())
    }
}

fn display_name(name: &str) -> String {
    let base = name
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or(name)
        .trim()
        .trim_start_matches('.');
    let clean: String = base.chars().filter(|c| !c.is_control()).collect();

    if clean.chars().count() <= 128 {
        return clean;
    }

    let (stem, extension) = clean.rsplit_once('.').unwrap_or((&clean, ""));
    let keep = 127usize.saturating_sub(extension.chars().count());

    format!(
        "{}.{extension}",
        stem.chars().take(keep).collect::<String>()
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> tempfile::TempDir {
        tempfile::Builder::new()
            .prefix(&format!("nodaw-workspace-files-{name}-"))
            .tempdir()
            .expect("scratch")
    }

    #[test]
    fn imports_by_content_and_reads_back_what_it_stored() {
        let folder = scratch("import");
        let store = WorkspaceFileStore::new(folder.path());
        let png = b"\x89PNG\r\n\x1a\nbody".to_vec();
        let stored = store.import("/home/me/Moodboard.PNG", &png).expect("png");

        assert_eq!(stored.name, "Moodboard.PNG");
        assert_eq!(stored.media_type, "image/png");
        assert_eq!(store.read(&stored.sha256).expect("read"), png);
        assert!(store.import("brief.pdf", b"not a pdf").is_err());
        assert!(store.import("track.mp3", b"not an mp3").is_err());
        assert!(store.read(&"0".repeat(64)).is_err());
    }

    #[test]
    fn derived_analyses_go_with_their_file() {
        let folder = scratch("derived");
        let store = WorkspaceFileStore::new(folder.path());
        let kept = store.import("notes.md", "# Brief".as_bytes()).expect("md");
        let gone = "a".repeat(64);
        let json = crate::persistence::project_store::tests_support::analysis_json(&kept.sha256);

        store
            .put_analysis(&kept.sha256, json.as_bytes())
            .expect("kept");
        store
            .put_analysis(
                &gone,
                crate::persistence::project_store::tests_support::analysis_json(&gone).as_bytes(),
            )
            .expect("orphan");
        assert!(
            store.put_analysis(&gone, json.as_bytes()).is_err(),
            "an analysis of another file is refused"
        );
        let earlier = format!(
            r#"{{"version":1,"sha256":"{}","bars":[],"vocalSeparation":"clean","stems":{{"vocalsClean":[{{"start":0.0,"end":9.5,"sha256":"{}","model":"m@1/1"}}]}}}}"#,
            kept.sha256,
            "c".repeat(64)
        );

        store
            .put_analysis(&kept.sha256, earlier.as_bytes())
            .expect("older pipeline");
        assert_eq!(
            store
                .earlier_clean_regions(&kept.sha256)
                .map(|(regions, separation)| (regions.len(), separation)),
            Some((1, "clean".to_string()))
        );
        store.prune(Duration::from_secs(3600));

        assert_eq!(store.analysis(&kept.sha256), Some(json.into_bytes()));
        assert!(store.analysis(&gone).is_none());
    }

    #[test]
    fn prunes_only_what_nothing_touched() {
        let folder = scratch("prune");
        let store = WorkspaceFileStore::new(folder.path());
        let stored = store.import("notes.md", "# Brief".as_bytes()).expect("md");

        store.prune(Duration::from_secs(3600));
        assert!(store.read(&stored.sha256).is_ok());

        store.prune(Duration::ZERO);
        assert!(store.read(&stored.sha256).is_err());
    }
}

use std::collections::BTreeMap;
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::process::{Command as Process, Stdio};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

use crate::control::ScanReport;

#[derive(Debug)]
pub enum ScanError {
    Io(io::Error),
    Timeout(Duration),
    Crashed(String),
    Invalid(String),
}

impl std::fmt::Display for ScanError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            ScanError::Io(error) => write!(f, "scan i/o: {error}"),
            ScanError::Timeout(timeout) => {
                write!(f, "the plugin did not finish scanning within {timeout:?}")
            }
            ScanError::Crashed(status) => write!(f, "the plugin crashed while scanning ({status})"),
            ScanError::Invalid(message) => write!(f, "invalid scan report: {message}"),
        }
    }
}

impl std::error::Error for ScanError {}

pub fn scan(binary: &Path, file: &Path, timeout: Duration) -> Result<ScanReport, ScanError> {
    let mut command = crate::process::helper_process_for(binary, file);

    command.arg("scan").arg(file);

    scan_with(command, timeout)
}

pub fn scan_with(mut command: Process, timeout: Duration) -> Result<ScanReport, ScanError> {
    let mut child = command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(ScanError::Io)?;

    crate::process::contain(&child);

    let mut stdout = child
        .stdout
        .take()
        .ok_or_else(|| ScanError::Invalid("no stdout".into()))?;
    let mut stderr = child
        .stderr
        .take()
        .ok_or_else(|| ScanError::Invalid("no stderr".into()))?;
    let output = std::thread::spawn(move || {
        let mut text = String::new();
        let _ = stdout.read_to_string(&mut text);

        text
    });
    let errors = std::thread::spawn(move || {
        let mut text = String::new();
        let _ = stderr.read_to_string(&mut text);

        text
    });
    let started = Instant::now();
    let status = loop {
        if let Some(status) = child.try_wait().map_err(ScanError::Io)? {
            break status;
        }

        if started.elapsed() > timeout {
            let _ = child.kill();
            let _ = child.wait();

            return Err(ScanError::Timeout(timeout));
        }

        std::thread::sleep(Duration::from_millis(5));
    };
    let text = output.join().unwrap_or_default();
    let errors = errors.join().unwrap_or_default();

    if !status.success() {
        let last = errors.lines().last().unwrap_or("").to_string();

        return Err(ScanError::Crashed(
            format!("{status} {last}").trim().to_string(),
        ));
    }

    serde_json::from_str(&text).map_err(|error| ScanError::Invalid(error.to_string()))
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Blocklist {
    pub entries: BTreeMap<String, BlockEntry>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BlockEntry {
    pub reason: String,
    pub fingerprint: String,
    #[serde(default)]
    pub helper: String,
}

const HELPER_VERSION: &str = env!("CARGO_PKG_VERSION");

impl Blocklist {
    pub fn load(path: &Path) -> Self {
        std::fs::read_to_string(path)
            .ok()
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default()
    }

    pub fn save(&self, path: &Path) -> io::Result<()> {
        std::fs::write(
            path,
            serde_json::to_string_pretty(self).map_err(io::Error::other)?,
        )
    }

    pub fn contains(&self, file: &Path) -> bool {
        self.entries
            .get(&file.to_string_lossy().into_owned())
            .is_some_and(|entry| {
                entry.helper == HELPER_VERSION
                    && Some(&entry.fingerprint) == fingerprint(file).as_ref()
            })
    }

    pub fn add(&mut self, file: &Path, reason: &str) {
        self.entries.insert(
            file.to_string_lossy().into_owned(),
            BlockEntry {
                reason: reason.into(),
                fingerprint: fingerprint(file).unwrap_or_default(),
                helper: HELPER_VERSION.into(),
            },
        );
    }
}

pub fn fingerprint(file: &Path) -> Option<String> {
    let metadata = std::fs::metadata(file).ok()?;

    if metadata.is_dir() {
        let mut entries = Vec::new();

        bundle_files(file, Path::new(""), 0, &mut entries)?;
        entries.sort();

        let mut hash = Fnv64::default();

        for (path, size, modified) in &entries {
            hash.write(path.as_bytes());
            hash.write(&[0]);
            hash.write(&size.to_le_bytes());
            hash.write(&modified.to_le_bytes());
        }

        return Some(format!("bundle:{}:{:016x}", entries.len(), hash.0));
    }

    Some(format!("{}:{}", metadata.len(), modified_nanos(&metadata)?))
}

const PRESET_ENTRIES: usize = 20_000;
const PRESET_DEPTH: usize = 8;

pub fn folders_fingerprint(folders: &[String]) -> String {
    let mut hash = Fnv64::default();
    let mut budget = PRESET_ENTRIES;

    for folder in folders {
        hash.write(folder.as_bytes());
        hash.write(&[0]);

        match std::fs::metadata(folder) {
            Ok(metadata) if metadata.is_dir() => {
                hash.write(b"d");
                preset_entries(Path::new(folder), 0, &mut budget, &mut hash);
            }
            Ok(metadata) => {
                hash.write(b"f");
                hash.write(&metadata.len().to_le_bytes());
                hash.write(&modified_nanos(&metadata).unwrap_or_default().to_le_bytes());
            }
            Err(_) => hash.write(b"-"),
        }
    }

    format!("{:016x}", hash.0)
}

fn preset_entries(folder: &Path, depth: usize, budget: &mut usize, hash: &mut Fnv64) {
    let Ok(entries) = std::fs::read_dir(folder) else {
        return;
    };
    let mut paths: Vec<PathBuf> = entries
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .collect();

    paths.sort();

    for path in paths {
        if *budget == 0 {
            return;
        }

        *budget -= 1;

        let Ok(metadata) = std::fs::metadata(&path) else {
            continue;
        };

        hash.write(path.as_os_str().as_encoded_bytes());
        hash.write(&[0]);

        if metadata.is_dir() {
            if depth < PRESET_DEPTH {
                preset_entries(&path, depth + 1, budget, hash);
            }

            continue;
        }

        hash.write(&metadata.len().to_le_bytes());
        hash.write(&modified_nanos(&metadata).unwrap_or_default().to_le_bytes());
    }
}

fn modified_nanos(metadata: &std::fs::Metadata) -> Option<u128> {
    Some(
        metadata
            .modified()
            .ok()?
            .duration_since(std::time::UNIX_EPOCH)
            .ok()?
            .as_nanos(),
    )
}

const BUNDLE_FILES: usize = 4_096;
const BUNDLE_DEPTH: usize = 6;

fn bundle_files(
    folder: &Path,
    relative: &Path,
    depth: usize,
    entries: &mut Vec<(String, u64, u128)>,
) -> Option<()> {
    for entry in std::fs::read_dir(folder).ok()? {
        let entry = entry.ok()?;
        let path = relative.join(entry.file_name());
        let metadata = std::fs::metadata(entry.path()).ok()?;

        if metadata.is_dir() {
            if depth >= BUNDLE_DEPTH {
                return None;
            }

            bundle_files(&entry.path(), &path, depth + 1, entries)?;
            continue;
        }

        if entries.len() >= BUNDLE_FILES {
            return None;
        }

        entries.push((
            path.to_string_lossy().into_owned(),
            metadata.len(),
            modified_nanos(&metadata)?,
        ));
    }

    Some(())
}

struct Fnv64(u64);

impl Default for Fnv64 {
    fn default() -> Self {
        Self(0xcbf2_9ce4_8422_2325)
    }
}

impl Fnv64 {
    fn write(&mut self, bytes: &[u8]) {
        for byte in bytes {
            self.0 ^= u64::from(*byte);
            self.0 = self.0.wrapping_mul(0x0000_0100_0000_01b3);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{folders_fingerprint, Blocklist};

    #[test]
    fn a_block_applies_only_to_the_helper_that_failed() {
        let file = std::env::temp_dir().join(format!("nodaw-blocked-{}.clap", std::process::id()));
        let mut blocklist = Blocklist::default();

        std::fs::write(&file, b"plugin").unwrap();
        blocklist.add(&file, "crashed");
        assert!(blocklist.contains(&file));

        for entry in blocklist.entries.values_mut() {
            entry.helper = String::new();
        }

        assert!(!blocklist.contains(&file));

        std::fs::remove_file(&file).unwrap();
    }

    #[test]
    fn preset_locations_change_their_fingerprint_whether_folder_or_single_file() {
        let root = std::env::temp_dir().join(format!("nodaw-preset-prints-{}", std::process::id()));
        let file = root.join("one.preset");
        let folder = root.join("bank");
        let locations = |path: &std::path::Path| vec![path.to_string_lossy().into_owned()];

        std::fs::create_dir_all(&folder).unwrap();
        std::fs::write(&file, b"a").unwrap();

        let (file_before, folder_before) = (
            folders_fingerprint(&locations(&file)),
            folders_fingerprint(&locations(&folder)),
        );

        std::fs::write(&file, b"ab").unwrap();
        std::fs::write(folder.join("new.preset"), b"x").unwrap();

        assert_ne!(
            folders_fingerprint(&locations(&file)),
            file_before,
            "an edited single-file location"
        );
        assert_ne!(
            folders_fingerprint(&locations(&folder)),
            folder_before,
            "a preset added to a folder"
        );

        let edited = folders_fingerprint(&locations(&file));

        std::fs::remove_file(&file).unwrap();

        assert_ne!(
            folders_fingerprint(&locations(&file)),
            edited,
            "a removed single-file location"
        );

        std::fs::remove_dir_all(&root).unwrap();
    }
}

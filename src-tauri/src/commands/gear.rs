use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::SystemTime;

use base64::{engine::general_purpose::STANDARD, Engine as _};
use nodaw_dsp::amp::{self, AmpInfo, MAX_CAPTURE_BYTES};
use nodaw_dsp::fx::cab::{self, CabInfo};
use serde::{Deserialize, Serialize};
use sha2::Digest as _;

use crate::security::error::CommandError;
use crate::security::folder_grants::FolderGrants;

const MAX_FOLDERS: usize = 64;
const MAX_DEPTH: usize = 6;
const MAX_FILES: usize = 4_000;
const MAX_FOLDER_ENTRIES: usize = 10_000;
const MAX_PICKED: usize = 256;
const MAX_DIRECTORIES: usize = 4_000;
const GRANTS_FILE: &str = "gear-folders.json";
const MAX_GRANTS: usize = 64;
const MAX_IR_FILE_BYTES: u64 = 2 * 1024 * 1024;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GearEntry {
    pub kind: &'static str,
    pub path: String,
    pub name: String,
    pub folder: String,
    pub bytes: u64,
    pub sha256: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub amp: Option<AmpInfo>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cab: Option<CabInfo>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GearScan {
    pub entries: Vec<GearEntry>,
    pub refused: Vec<GearRefusal>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GearRefusal {
    pub path: String,
    pub reason: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GearScanRequest {
    pub folders: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GearReadRequest {
    pub path: String,
}

type Inspected = Result<GearEntry, String>;

#[derive(Default)]
struct Library {
    cache: HashMap<PathBuf, (u64, Option<SystemTime>, Inspected)>,
    readable: HashSet<PathBuf>,
    picked: HashSet<PathBuf>,
}

fn library() -> std::sync::MutexGuard<'static, Library> {
    static LIBRARY: OnceLock<Mutex<Library>> = OnceLock::new();
    LIBRARY
        .get_or_init(Default::default)
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

#[tauri::command(rename = "gear.scan")]
pub async fn gear_scan(
    app: tauri::AppHandle,
    request: GearScanRequest,
) -> Result<GearScan, CommandError> {
    if request.folders.len() > MAX_FOLDERS {
        return Err(CommandError::service(format!(
            "scan at most {MAX_FOLDERS} folders"
        )));
    }

    let granted = Grants::of(&app)?;
    let folders: Vec<PathBuf> = request
        .folders
        .iter()
        .filter_map(|folder| granted.allowed(Path::new(folder)))
        .collect();

    tauri::async_runtime::spawn_blocking(move || scan(&folders))
        .await
        .map_err(|error| CommandError::service(format!("library scan failed: {error}")))
}

#[tauri::command(rename = "gear.pick_files")]
pub async fn gear_pick_files() -> Result<GearScan, CommandError> {
    let picked = rfd::AsyncFileDialog::new()
        .set_title("Add amp captures or cabinet IRs")
        .add_filter("Amp captures and cabinet IRs", &["nam", "wav"])
        .pick_files()
        .await
        .unwrap_or_default();
    let paths: Vec<PathBuf> = picked
        .iter()
        .map(|file| file.path().to_path_buf())
        .collect();

    tauri::async_runtime::spawn_blocking(move || {
        let mut scan = GearScan {
            entries: Vec::new(),
            refused: Vec::new(),
        };

        for path in paths.iter().take(MAX_FILES) {
            collect(path, Path::new(""), &mut scan);
            let mut library = library();

            if library.picked.len() >= MAX_PICKED {
                library.picked.clear();
            }

            library.picked.insert(path.clone());
        }

        scan
    })
    .await
    .map_err(|error| CommandError::service(format!("reading the picked files failed: {error}")))
}

#[tauri::command(rename = "gear.pick_folder")]
pub async fn gear_pick_folder(app: tauri::AppHandle) -> Result<Option<String>, CommandError> {
    let Some(folder) = rfd::AsyncFileDialog::new()
        .set_title("Add an amp and cabinet folder")
        .pick_folder()
        .await
    else {
        return Ok(None);
    };
    let folder = folder.path().to_path_buf();

    Grants::of(&app)?.grant(&folder)?;

    Ok(Some(folder.to_string_lossy().into_owned()))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GearGrantRequest {
    pub path: String,
}

#[tauri::command(rename = "gear.grant_folder")]
pub fn gear_grant_folder(
    app: tauri::AppHandle,
    guard: tauri::State<'_, std::sync::Mutex<crate::security::path_guard::PathGuard>>,
    request: GearGrantRequest,
) -> Result<String, CommandError> {
    let folder = guard
        .lock()
        .map_err(|_| CommandError::service("path guard lock is poisoned"))?
        .register_named(&request.path)?;

    if !folder.is_dir() {
        return Err(CommandError::service(format!(
            "{} is not a folder",
            folder.display()
        )));
    }

    Grants::of(&app)?.grant(&folder)?;

    Ok(folder.to_string_lossy().into_owned())
}

struct Grants {
    store: FolderGrants,
    fixed: Vec<PathBuf>,
}

impl Grants {
    fn of(app: &tauri::AppHandle) -> Result<Self, CommandError> {
        use tauri::Manager as _;

        let data = app
            .path()
            .app_data_dir()
            .map_err(|error| CommandError::service(format!("no app data folder: {error}")))?;
        let fixed = [
            Some(PathBuf::from(gear_default_folder(app.clone())?)),
            crate::commands::content::app_content_root(app),
        ]
        .into_iter()
        .flatten()
        .collect();

        Ok(Self {
            store: FolderGrants::new(&data, GRANTS_FILE, MAX_GRANTS),
            fixed,
        })
    }

    // Both sides resolved, so `..` and links cannot step out of a granted folder; missing folders are refused.
    fn allowed(&self, folder: &Path) -> Option<PathBuf> {
        self.store.allows(folder, &self.fixed)
    }

    fn grant(self, folder: &Path) -> Result<(), CommandError> {
        if self.allowed(folder).is_none() {
            self.store.grant(folder)?;
        }

        Ok(())
    }
}

#[tauri::command(rename = "gear.default_folder")]
pub fn gear_default_folder(app: tauri::AppHandle) -> Result<String, CommandError> {
    use tauri::Manager as _;

    let documents = app
        .path()
        .document_dir()
        .map_err(|error| CommandError::service(format!("no documents folder: {error}")))?;

    Ok(documents
        .join("NoDAW")
        .join("Amps")
        .to_string_lossy()
        .into_owned())
}

// Opens only the default library folder, never one the webview names.
#[tauri::command(rename = "gear.open_folder")]
pub fn gear_open_folder(app: tauri::AppHandle) -> Result<(), CommandError> {
    let folder = PathBuf::from(gear_default_folder(app)?);

    std::fs::create_dir_all(&folder)
        .map_err(|error| CommandError::service(format!("cannot create the folder: {error}")))?;

    let url = url::Url::from_directory_path(&folder)
        .map_err(|_| CommandError::service("the library folder has no file URL"))?;

    crate::filesystem::open_in_browser(url.as_str())
        .map_err(|error| CommandError::service(format!("cannot open the folder: {error}")))
}

#[tauri::command(rename = "gear.read")]
pub async fn gear_read(request: GearReadRequest) -> Result<String, CommandError> {
    let path = PathBuf::from(&request.path);

    if !library().readable.contains(&path) {
        return Err(CommandError::service(
            "this file is not in the amp and cabinet library",
        ));
    }

    tauri::async_runtime::spawn_blocking(move || {
        let (bytes, _) = crate::filesystem::read_binary_file(&path, Some(MAX_CAPTURE_BYTES as u64))
            .map_err(|error| format!("cannot read `{}`: {error}", path.display()))?;

        Ok::<_, String>(STANDARD.encode(bytes))
    })
    .await
    .map_err(|error| CommandError::service(format!("reading the file failed: {error}")))?
    .map_err(CommandError::service)
}

fn scan(folders: &[PathBuf]) -> GearScan {
    let mut scan = GearScan {
        entries: Vec::new(),
        refused: Vec::new(),
    };
    let mut files = Vec::new();
    let mut directories = 0usize;
    let mut truncated = Vec::new();

    for folder in folders {
        walk(
            folder,
            folder,
            0,
            &mut files,
            &mut directories,
            &mut truncated,
        );
    }

    scan.refused
        .extend(truncated.into_iter().map(|folder| GearRefusal {
            path: folder.to_string_lossy().into_owned(),
            reason: format!("only the first {MAX_FOLDER_ENTRIES} entries of this folder were read"),
        }));

    {
        let mut library = library();
        let library = &mut *library;
        let kept: HashSet<PathBuf> = files
            .iter()
            .map(|(path, _)| path.clone())
            .chain(library.picked.iter().cloned())
            .collect();

        library.cache.retain(|path, _| kept.contains(path));
        library
            .readable
            .retain(|path| library.picked.contains(path));
    }

    for (path, folder) in files.iter().take(MAX_FILES) {
        collect(path, folder, &mut scan);
    }

    scan.entries.sort_by(|left, right| {
        (left.kind, &left.name, &left.path).cmp(&(right.kind, &right.name, &right.path))
    });
    scan
}

fn walk(
    folder: &Path,
    root: &Path,
    depth: usize,
    files: &mut Vec<(PathBuf, PathBuf)>,
    directories: &mut usize,
    truncated: &mut Vec<PathBuf>,
) {
    if *directories >= MAX_DIRECTORIES {
        return;
    }

    *directories += 1;

    let Ok(entries) = std::fs::read_dir(folder) else {
        return;
    };
    let mut entries: Vec<_> = entries.flatten().take(MAX_FOLDER_ENTRIES + 1).collect();

    if entries.len() > MAX_FOLDER_ENTRIES {
        entries.truncate(MAX_FOLDER_ENTRIES);
        truncated.push(folder.to_path_buf());
    }

    entries.sort_by_key(|entry| entry.file_name());

    for entry in entries {
        if files.len() >= MAX_FILES {
            return;
        }

        let path = entry.path();
        let Ok(kind) = entry.file_type() else {
            continue;
        };

        if kind.is_dir() && depth < MAX_DEPTH {
            walk(&path, root, depth + 1, files, directories, truncated);
        } else if kind.is_file() && extension(&path).is_some() {
            files.push((path, root.to_path_buf()));
        }
    }
}

fn extension(path: &Path) -> Option<&'static str> {
    match path.extension()?.to_str()?.to_ascii_lowercase().as_str() {
        "nam" => Some("amp"),
        "wav" => Some("cab"),
        _ => None,
    }
}

fn collect(path: &Path, folder: &Path, scan: &mut GearScan) {
    let Some(kind) = extension(path) else {
        return;
    };
    let Ok(metadata) = std::fs::metadata(path) else {
        return;
    };
    let size = metadata.len();
    let modified = metadata.modified().ok();
    let cached = library()
        .cache
        .get(path)
        .filter(|(bytes, time, _)| *bytes == size && *time == modified)
        .map(|(_, _, inspected)| inspected.clone());
    let inspected = cached.unwrap_or_else(|| {
        let inspected = inspect(path, kind, size);
        library()
            .cache
            .insert(path.to_path_buf(), (size, modified, inspected.clone()));
        inspected
    });

    match inspected {
        Ok(mut entry) => {
            entry.folder = folder.to_string_lossy().into_owned();
            library().readable.insert(path.to_path_buf());
            scan.entries.push(entry);
        }
        Err(_) if kind == "cab" && size > MAX_IR_FILE_BYTES => {}
        Err(reason) => scan.refused.push(GearRefusal {
            path: path.to_string_lossy().into_owned(),
            reason,
        }),
    }
}

fn inspect(path: &Path, kind: &'static str, size: u64) -> Inspected {
    let limit = if kind == "amp" {
        MAX_CAPTURE_BYTES as u64
    } else {
        MAX_IR_FILE_BYTES
    };

    if size > limit {
        return Err(format!("larger than {} MiB", limit / 1024 / 1024));
    }

    let (bytes, _) = crate::filesystem::read_binary_file(path, Some(limit))
        .map_err(|error| error.to_string())?;
    let mut entry = GearEntry {
        kind,
        path: path.to_string_lossy().into_owned(),
        name: path
            .file_stem()
            .map(|stem| stem.to_string_lossy().into_owned())
            .unwrap_or_default(),
        folder: String::new(),
        bytes: size,
        sha256: format!("{:x}", sha2::Sha256::digest(&bytes)),
        amp: None,
        cab: None,
    };

    if kind == "amp" {
        entry.amp = Some(amp::inspect(&bytes)?);
    } else {
        entry.cab = Some(cab::inspect(&bytes, true)?);
    }

    Ok(entry)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn wav(path: &Path, frames: usize) {
        let spec = hound::WavSpec {
            channels: 1,
            sample_rate: 48_000,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        };
        let mut writer = hound::WavWriter::create(path, spec).unwrap();

        for index in 0..frames {
            writer.write_sample(((frames - index) * 8) as i16).unwrap();
        }

        writer.finalize().unwrap();
    }

    #[test]
    fn a_scan_lists_captures_and_irs_reports_broken_ones_and_reads_only_listed_files() {
        let root = tempfile::tempdir().unwrap();
        let nested = root.path().join("Marshall").join("crunch");
        std::fs::create_dir_all(&nested).unwrap();
        std::fs::write(
            nested.join("Plexi Crunch.nam"),
            br#"{"version":"0.7.0","architecture":"Linear","config":{"receptive_field":1,"bias":false},"weights":[1.0],"sample_rate":48000,"metadata":{"gear_make":"Marshall","gear_type":"amp"}}"#,
        )
        .unwrap();
        std::fs::write(root.path().join("broken.nam"), b"{}").unwrap();
        std::fs::write(root.path().join("notes.txt"), b"hello").unwrap();
        wav(&root.path().join("V30 SM57.wav"), 2_000);

        let scan = scan(&[root.path().to_path_buf()]);

        assert_eq!(
            scan.entries
                .iter()
                .map(|entry| (entry.kind, entry.name.as_str()))
                .collect::<Vec<_>>(),
            vec![("amp", "Plexi Crunch"), ("cab", "V30 SM57")]
        );
        assert_eq!(
            scan.entries[0]
                .amp
                .as_ref()
                .and_then(|info| info.gear_make.as_deref()),
            Some("Marshall")
        );
        assert_eq!(scan.refused.len(), 1);
        assert!(library()
            .readable
            .contains(&nested.join("Plexi Crunch.nam")));
        assert!(!library().readable.contains(&root.path().join("broken.nam")));
    }
}

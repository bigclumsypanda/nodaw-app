use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use super::unpack::{self, ArchiveKind, Selection};

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct InstallRecord {
    pub id: String,
    pub name: String,
    pub version: String,
    pub files: Vec<String>,
    pub source: String,
}

pub struct ArchivePart<'a> {
    pub path: &'a Path,
    pub kind: ArchiveKind,
    pub wanted: &'a [String],
}

pub struct ContentPart<'a> {
    pub archive: ArchivePart<'a>,
    pub to: &'a str,
}

const RECORD_FILE: &str = "nodaw-install.json";

pub const FILE_SOURCE: &str = "file";

pub fn managed_root(app_data: &Path) -> PathBuf {
    app_data.join("plugins")
}

pub fn install(
    root: &Path,
    mut record: InstallRecord,
    plugin: &ArchivePart<'_>,
    content: Option<&ContentPart<'_>>,
) -> Result<InstallRecord, String> {
    let staging = root.join(format!(".staging-{}", record.id));
    let next = root.join(format!(".next-{}", record.id));
    let result = (|| {
        unpack::extract(
            plugin.path,
            plugin.kind,
            &Selection {
                wanted: plugin.wanted,
            },
            &staging,
        )?;
        fresh(&next)?;

        let placed = if plugin.wanted.is_empty() {
            place_found(&staging, &next)?
        } else {
            place_wanted(&staging, plugin.wanted, &next)?
        };

        if let Some(content) = content {
            unpack::extract(
                content.archive.path,
                content.archive.kind,
                &Selection {
                    wanted: content.archive.wanted,
                },
                &staging,
            )?;

            for from in content.archive.wanted {
                fs::rename(
                    staging.join(from.trim_start_matches("./")),
                    next.join(content.to),
                )
                .map_err(|error| format!("cannot place the plugin's data: {error}"))?;
            }
        }

        record.files = placed;

        if record.source == FILE_SOURCE {
            record.id = file_id(&record.files);
        }

        remove_overlapping(root, &record)?;
        fs::write(
            next.join(RECORD_FILE),
            serde_json::to_vec_pretty(&record).map_err(|error| error.to_string())?,
        )
        .map_err(|error| error.to_string())?;

        let target = root.join(&record.id);

        if target.exists() {
            fs::remove_dir_all(&target).map_err(|error| error.to_string())?;
        }

        fs::rename(&next, &target).map_err(|error| error.to_string())
    })();

    let _ = fs::remove_dir_all(&staging);
    let _ = fs::remove_dir_all(&next);

    result.map(|()| record)
}

pub fn uninstall(root: &Path, id: &str) -> Result<(), String> {
    let folder = root.join(id);

    if id.contains(['/', '\\']) || id.starts_with('.') || !folder.join(RECORD_FILE).is_file() {
        return Err(format!("`{id}` was not installed by NoDAW"));
    }

    fs::remove_dir_all(&folder).map_err(|error| error.to_string())
}

pub fn installed(root: &Path) -> Vec<InstallRecord> {
    let Ok(entries) = fs::read_dir(root) else {
        return Vec::new();
    };
    let mut records: Vec<InstallRecord> = entries
        .flatten()
        .filter_map(|entry| fs::read(entry.path().join(RECORD_FILE)).ok())
        .filter_map(|bytes| serde_json::from_slice(&bytes).ok())
        .collect();

    records.sort_by(|left, right| left.id.cmp(&right.id));
    records
}

fn file_id(files: &[String]) -> String {
    let name = files
        .iter()
        .min()
        .map(|file| {
            file.rsplit_once('.')
                .map_or(file.as_str(), |(stem, _)| stem)
        })
        .unwrap_or_default();

    format!("file-{}", slug(name))
}

pub fn slug(name: &str) -> String {
    name.to_lowercase()
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|part| !part.is_empty())
        .take(6)
        .collect::<Vec<_>>()
        .join("-")
}

fn remove_overlapping(root: &Path, record: &InstallRecord) -> Result<(), String> {
    for other in installed(root) {
        let overlaps = other.files.iter().any(|file| record.files.contains(file));

        if other.id != record.id && other.source == FILE_SOURCE && overlaps {
            uninstall(root, &other.id)?;
        }
    }

    Ok(())
}

fn fresh(folder: &Path) -> Result<(), String> {
    if folder.exists() {
        fs::remove_dir_all(folder).map_err(|error| error.to_string())?;
    }

    fs::create_dir_all(folder).map_err(|error| error.to_string())
}

fn place_wanted(staging: &Path, wanted: &[String], next: &Path) -> Result<Vec<String>, String> {
    let mut placed = Vec::new();

    for path in wanted {
        let path = path.trim_start_matches("./");
        let source = staging.join(path);
        let name = Path::new(path)
            .file_name()
            .ok_or_else(|| format!("`{path}` names no file"))?;

        if !source.exists() {
            return Err(format!("the download lacks `{path}`"));
        }

        fs::rename(&source, next.join(name)).map_err(|error| error.to_string())?;
        placed.push(name.to_string_lossy().into_owned());
    }

    Ok(placed)
}

fn place_found(staging: &Path, next: &Path) -> Result<Vec<String>, String> {
    let mut found = Vec::new();

    bundles(staging, 0, &mut found);

    if found.is_empty() {
        return Err("the file holds no CLAP or VST3 plugin for this system".into());
    }

    let mut placed = Vec::new();

    for source in found {
        let name = source
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default();

        if placed.contains(&name) {
            continue;
        }

        fs::rename(&source, next.join(&name)).map_err(|error| error.to_string())?;
        placed.push(name);
    }

    Ok(placed)
}

fn bundles(folder: &Path, depth: usize, found: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(folder) else {
        return;
    };
    let mut paths: Vec<PathBuf> = entries.flatten().map(|entry| entry.path()).collect();

    paths.sort();

    for path in paths {
        let name = path
            .file_name()
            .map(|name| name.to_string_lossy().to_lowercase())
            .unwrap_or_default();

        if name.starts_with('.') || name == "__macosx" {
            continue;
        }

        if name.ends_with(".clap") || name.ends_with(".vst3") {
            if for_this_system(&path) {
                found.push(path);
            }
        } else if depth < 8 && path.is_dir() {
            bundles(&path, depth + 1, found);
        }
    }
}

fn for_this_system(path: &Path) -> bool {
    if path.is_dir() {
        return path
            .join("Contents")
            .join(format!("{}-linux", std::env::consts::ARCH))
            .is_dir();
    }

    let mut magic = [0u8; 4];

    fs::File::open(path)
        .and_then(|mut file| std::io::Read::read_exact(&mut file, &mut magic))
        .is_ok_and(|()| magic == *b"\x7fELF")
}

pub fn glibc_version() -> Option<(u32, u32)> {
    #[cfg(all(target_os = "linux", target_env = "gnu"))]
    {
        // SAFETY: returns a static NUL-terminated string owned by glibc.
        let text = unsafe { std::ffi::CStr::from_ptr(libc::gnu_get_libc_version()) }
            .to_string_lossy()
            .into_owned();

        return parse_version(&text);
    }

    #[allow(unreachable_code)]
    None
}

pub fn parse_version(text: &str) -> Option<(u32, u32)> {
    let mut parts = text.split('.');

    Some((
        parts.next()?.parse().ok()?,
        parts
            .next()?
            .split(|c: char| !c.is_ascii_digit())
            .next()?
            .parse()
            .ok()?,
    ))
}

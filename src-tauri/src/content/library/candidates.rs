use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;

use super::drumgizmo;

const MAX_DEPTH: usize = 4;
const MAX_DIRECTORIES: usize = 2_000;
const MAX_FOLDER_ENTRIES: usize = 5_000;
pub const MAX_CANDIDATES: usize = 200;

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryCandidate {
    pub path: String,
    pub kind: &'static str,
    pub format: &'static str,
    pub name: String,
}

pub fn candidates(root: &Path) -> Vec<LibraryCandidate> {
    let mut found = Vec::new();
    let mut pending = vec![(root.to_path_buf(), 0usize)];
    let mut opened = 0usize;

    while let Some((folder, depth)) = pending.pop() {
        if opened >= MAX_DIRECTORIES || found.len() >= MAX_CANDIDATES {
            break;
        }

        opened += 1;

        let Some(listing) = Listing::read(&folder) else {
            continue;
        };

        if let Some(format) = listing.folder_format(&folder) {
            found.push(candidate(&folder, "folder", format));
            continue;
        }

        for file in &listing.files {
            if let Some(format) = file_format(file) {
                found.push(candidate(file, "file", format));
            }
        }

        if depth < MAX_DEPTH {
            pending.extend(
                listing
                    .folders
                    .into_iter()
                    .rev()
                    .map(|child| (child, depth + 1)),
            );
        }
    }

    found.truncate(MAX_CANDIDATES);
    found
}

fn candidate(path: &Path, kind: &'static str, format: &'static str) -> LibraryCandidate {
    LibraryCandidate {
        path: path.to_string_lossy().into_owned(),
        kind,
        format,
        name: path
            .file_stem()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default(),
    }
}

fn file_format(file: &Path) -> Option<&'static str> {
    match extension(file).as_str() {
        "sf2" => Some("sf2"),
        "dslibrary" => Some("decent"),
        "multisample" => Some("multisample"),
        "zip" => Some("archive"),
        _ => None,
    }
}

fn extension(path: &Path) -> String {
    path.extension()
        .map(|extension| extension.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default()
}

struct Listing {
    files: Vec<PathBuf>,
    folders: Vec<PathBuf>,
}

impl Listing {
    fn read(folder: &Path) -> Option<Self> {
        let mut files = Vec::new();
        let mut folders = Vec::new();

        for entry in fs::read_dir(folder)
            .ok()?
            .take(MAX_FOLDER_ENTRIES)
            .flatten()
        {
            let Ok(kind) = entry.file_type() else {
                continue;
            };
            let hidden = entry.file_name().to_string_lossy().starts_with('.');

            if hidden || kind.is_symlink() {
                continue;
            }

            if kind.is_dir() {
                folders.push(entry.path());
            } else if kind.is_file() {
                files.push(entry.path());
            }
        }

        files.sort();
        folders.sort();

        Some(Self { files, folders })
    }

    fn folder_format(&self, folder: &Path) -> Option<&'static str> {
        let has = |wanted: &str| self.files.iter().any(|file| extension(file) == wanted);
        let multisample = self.files.iter().any(|file| {
            file.file_name()
                .is_some_and(|name| name.eq_ignore_ascii_case("multisample.xml"))
        });

        if has("sfz") {
            return Some("sfz");
        }

        if has("dspreset") {
            return Some("decent");
        }

        if multisample {
            return Some("multisample");
        }

        drumgizmo::kit_in(folder).map(|_| "drumgizmo")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_library_folders_and_files_without_descending_into_a_library() {
        let root = std::env::temp_dir().join(format!("nodaw-candidates-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);

        for folder in ["Strings/samples", "Banks", "Kits/.hidden"] {
            fs::create_dir_all(root.join(folder)).unwrap();
        }

        fs::write(root.join("Strings/violins.sfz"), "<region> sample=a.wav").unwrap();
        fs::write(root.join("Strings/samples/inner.sfz"), "").unwrap();
        fs::write(root.join("Banks/piano.sf2"), b"RIFF").unwrap();
        fs::write(root.join("Banks/notes.txt"), b"").unwrap();
        fs::write(root.join("Kits/.hidden/kit.sfz"), b"").unwrap();

        let found = candidates(&root);
        let listed: Vec<(&str, &str, &str)> = found
            .iter()
            .map(|candidate| (candidate.name.as_str(), candidate.kind, candidate.format))
            .collect();

        assert_eq!(
            listed,
            vec![("piano", "file", "sf2"), ("Strings", "folder", "sfz")]
        );

        let _ = fs::remove_dir_all(&root);
    }
}

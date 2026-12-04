use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::content::manifest::PackLibrary;

pub const LISTING_FILE: &str = "library.json";
pub const MAX_LISTED_FILES: usize = 200_000;
const MAX_LISTING_BYTES: u64 = 32 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ListedFile {
    pub path: String,
    pub bytes: u64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LibraryListing {
    pub files: Vec<ListedFile>,
}

impl LibraryListing {
    pub fn read(pack: &Path) -> Result<Self, String> {
        let path = pack.join(LISTING_FILE);
        let metadata =
            std::fs::metadata(&path).map_err(|_| "the pack has no library listing".to_string())?;

        if metadata.len() > MAX_LISTING_BYTES {
            return Err("the library listing is larger than 32 MiB".into());
        }

        let text = std::fs::read_to_string(&path)
            .map_err(|error| format!("cannot read the library listing: {error}"))?;
        let listing: Self = serde_json::from_str(&text)
            .map_err(|error| format!("invalid library listing: {error}"))?;

        if listing.files.len() > MAX_LISTED_FILES {
            return Err(format!(
                "the library listing names more than {MAX_LISTED_FILES} files"
            ));
        }

        if let Some(file) = listing.files.iter().find(|file| {
            super::library_path::resolve("", &file.path).as_deref() != Ok(file.path.as_str())
        }) {
            return Err(format!(
                "the library listing names `{}`, which is not a path inside the library",
                file.path
            ));
        }

        Ok(listing)
    }

    pub fn write(&self, pack: &Path) -> Result<(), String> {
        let text = serde_json::to_vec(self).map_err(|error| error.to_string())?;

        std::fs::write(pack.join(LISTING_FILE), text)
            .map_err(|error| format!("cannot write the library listing: {error}"))
    }
}

// Links are followed, then the file must stay inside `root`; a relative root would read from the working directory.
pub fn listed_size(root: &Path, file: &ListedFile) -> Option<u64> {
    if !root.is_absolute() {
        return None;
    }

    let path = dunce::canonicalize(root.join(&file.path)).ok()?;
    let metadata = std::fs::metadata(&path).ok()?;

    (path.starts_with(root) && metadata.is_file()).then_some(metadata.len())
}

pub fn library_root(pack: &Path, library: &PackLibrary) -> PathBuf {
    let path = Path::new(&library.path);

    if path.is_absolute() {
        path.to_path_buf()
    } else {
        pack.join(path)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_listing_names_only_paths_inside_the_library() {
        let pack = std::env::temp_dir().join(format!("nodaw-listing-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&pack);
        std::fs::create_dir_all(&pack).unwrap();

        let listed = |path: &str| LibraryListing {
            files: vec![ListedFile {
                path: path.into(),
                bytes: 4,
            }],
        };

        listed("Piano/C4.wav").write(&pack).unwrap();
        assert!(LibraryListing::read(&pack).is_ok());

        for escaping in [
            "../secret.wav",
            "/etc/passwd",
            "Piano/../../x.wav",
            "Piano/./C4.wav",
            "C:/x.wav",
            "",
        ] {
            listed(escaping).write(&pack).unwrap();

            let error = LibraryListing::read(&pack).expect_err(escaping);

            assert!(
                error.contains("not a path inside the library"),
                "{escaping}: {error}"
            );
        }

        let _ = std::fs::remove_dir_all(&pack);
    }

    #[test]
    fn a_relative_root_finds_no_file() {
        let here = ListedFile {
            path: "Cargo.toml".into(),
            bytes: 0,
        };

        assert!(Path::new("Cargo.toml").is_file());
        assert_eq!(listed_size(Path::new(""), &here), None);
        assert_eq!(listed_size(Path::new("."), &here), None);
    }
}

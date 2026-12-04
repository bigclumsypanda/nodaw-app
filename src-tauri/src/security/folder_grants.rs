use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use super::error::CommandError;

const GRANTS_VERSION: u32 = 1;

#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct GrantsFile {
    version: u32,
    folders: Vec<PathBuf>,
}

pub struct FolderGrants {
    file: PathBuf,
    max: usize,
}

impl FolderGrants {
    pub fn new(app_data_dir: &Path, file_name: &str, max: usize) -> Self {
        Self {
            file: app_data_dir.join(file_name),
            max,
        }
    }

    pub fn load(&self) -> Vec<PathBuf> {
        let Ok(bytes) = std::fs::read(&self.file) else {
            return Vec::new();
        };
        let folders = match serde_json::from_slice::<GrantsFile>(&bytes) {
            Ok(parsed) if parsed.version == GRANTS_VERSION => parsed.folders,
            Ok(_) => Vec::new(),
            Err(_) => serde_json::from_slice::<Vec<PathBuf>>(&bytes).unwrap_or_default(),
        };

        folders
            .into_iter()
            .filter(|folder| folder.is_absolute())
            .take(self.max)
            .collect()
    }

    pub fn live(&self) -> Vec<PathBuf> {
        self.load()
            .into_iter()
            .filter(|folder| resolves_to_itself(folder))
            .collect()
    }

    pub fn grant(&self, folder: &Path) -> Result<PathBuf, CommandError> {
        let resolved = dunce::canonicalize(folder).map_err(|error| {
            CommandError::service(format!("cannot open {}: {error}", folder.display()))
        })?;

        if !resolved.is_dir() {
            return Err(CommandError::service(format!(
                "{} is not a folder",
                resolved.display()
            )));
        }

        let mut folders = self.load();

        if !folders.contains(&resolved) {
            if folders.len() >= self.max {
                return Err(CommandError::service(format!(
                    "at most {} folders can be added; remove one first",
                    self.max
                )));
            }

            folders.push(resolved.clone());
            self.save(&folders)?;
        }

        Ok(resolved)
    }

    pub fn revoke(&self, folder: &Path) -> Result<(), CommandError> {
        let mut folders = self.load();
        let before = folders.len();

        folders.retain(|granted| granted != folder);

        if folders.len() == before {
            return Ok(());
        }

        self.save(&folders)
    }

    pub fn allows(&self, folder: &Path, fixed: &[PathBuf]) -> Option<PathBuf> {
        let resolved = dunce::canonicalize(folder).ok()?;
        let fixed = fixed
            .iter()
            .filter_map(|folder| dunce::canonicalize(folder).ok());

        fixed
            .chain(self.live())
            .any(|granted| resolved.starts_with(granted))
            .then_some(resolved)
    }

    fn save(&self, folders: &[PathBuf]) -> Result<(), CommandError> {
        let text = serde_json::to_vec_pretty(&GrantsFile {
            version: GRANTS_VERSION,
            folders: folders.to_vec(),
        })
        .map_err(|error| CommandError::service(error.to_string()))?;

        if let Some(parent) = self.file.parent() {
            crate::filesystem::ensure_directory(parent)
                .map_err(|error| CommandError::service(error.to_string()))?;
        }

        crate::filesystem::atomic_write(&self.file, &text)
            .map_err(|error| CommandError::service(error.to_string()))
    }
}

fn resolves_to_itself(folder: &Path) -> bool {
    dunce::canonicalize(folder).is_ok_and(|resolved| resolved == folder) && folder.is_dir()
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TempDir(PathBuf);

    impl TempDir {
        fn new(tag: &str) -> Self {
            let path = std::env::temp_dir()
                .join(format!("nodaw-folder-grants-{tag}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&path);
            std::fs::create_dir_all(&path).expect("temp dir");

            Self(dunce::canonicalize(&path).expect("canonical"))
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn grants_resolved_folders_once_and_takes_them_back() {
        let dir = TempDir::new("grant");
        let data = dir.0.join("data");
        let plugins = dir.0.join("plugins");
        std::fs::create_dir_all(plugins.join("sub")).unwrap();
        let grants = FolderGrants::new(&data, "plugin-folders.json", 2);

        let granted = grants.grant(&plugins.join("sub/..")).expect("granted");

        assert_eq!(granted, plugins);
        assert_eq!(grants.grant(&plugins).expect("again"), plugins);
        assert_eq!(grants.load(), vec![plugins.clone()]);
        assert_eq!(
            grants.allows(&plugins.join("sub"), &[]),
            Some(plugins.join("sub"))
        );
        assert!(grants.grant(&dir.0.join("missing")).is_err());
        assert!(
            grants.grant(&data.join("plugin-folders.json")).is_err(),
            "a file is no folder"
        );

        grants.revoke(&plugins).expect("revoked");

        assert_eq!(grants.allows(&plugins, &[]), None);
    }

    #[test]
    fn allows_nothing_outside_its_grants_and_app_folders() {
        let dir = TempDir::new("allows");
        let granted = dir.0.join("granted");
        let fixed = dir.0.join("fixed");
        let outside = dir.0.join("outside");

        for folder in [&granted, &fixed, &outside] {
            std::fs::create_dir_all(folder).unwrap();
        }

        let grants = FolderGrants::new(&dir.0, "gear-folders.json", 8);

        grants.grant(&granted).unwrap();

        assert!(grants.allows(&granted, &[]).is_some());
        assert!(grants
            .allows(&fixed, std::slice::from_ref(&fixed))
            .is_some());
        assert_eq!(grants.allows(&outside, std::slice::from_ref(&fixed)), None);
        assert_eq!(grants.allows(&granted.join("../outside"), &[]), None);
        assert_eq!(grants.allows(&dir.0.join("missing"), &[]), None);
    }

    #[cfg(unix)]
    #[test]
    fn a_granted_folder_swapped_for_a_link_reaches_nothing() {
        let dir = TempDir::new("swap");
        let granted = dir.0.join("granted");
        let elsewhere = dir.0.join("elsewhere");

        std::fs::create_dir_all(&granted).unwrap();
        std::fs::create_dir_all(&elsewhere).unwrap();

        let grants = FolderGrants::new(&dir.0, "plugin-folders.json", 8);

        grants.grant(&granted).unwrap();
        std::fs::remove_dir(&granted).unwrap();
        std::os::unix::fs::symlink(&elsewhere, &granted).unwrap();

        assert!(grants.live().is_empty());
        assert_eq!(grants.allows(&granted, &[]), None);
        assert_eq!(grants.allows(&elsewhere, &[]), None);
    }

    #[test]
    fn a_foreign_file_grants_nothing_and_the_first_gear_format_is_read() {
        let dir = TempDir::new("formats");
        let folder = dir.0.join("amps");
        std::fs::create_dir_all(&folder).unwrap();
        let grants = FolderGrants::new(&dir.0, "gear-folders.json", 8);
        let file = dir.0.join("gear-folders.json");

        std::fs::write(&file, b"{\"version\":9,\"folders\":[\"/\"]}").unwrap();
        assert!(grants.load().is_empty());

        std::fs::write(&file, b"not json").unwrap();
        assert!(grants.load().is_empty());

        std::fs::write(
            &file,
            serde_json::to_vec(&vec![&folder, &PathBuf::from("relative")]).unwrap(),
        )
        .unwrap();
        assert_eq!(grants.load(), vec![folder]);
    }
}

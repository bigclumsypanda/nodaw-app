use std::path::{Path, PathBuf};

use nodaw_plugin_ipc::control::PresetInfo;

const FOLDER_LIMIT: usize = 4_096;

pub fn under(root: &Path, matches: impl Fn(&Path) -> bool, limit: usize) -> Vec<PathBuf> {
    if root.is_file() {
        return if matches(root) {
            vec![root.to_path_buf()]
        } else {
            Vec::new()
        };
    }

    let mut files = Vec::new();
    let mut folders = vec![root.to_path_buf()];
    let mut entered = 0;

    while let Some(folder) = folders.pop() {
        entered += 1;

        if entered > FOLDER_LIMIT {
            break;
        }

        let Ok(entries) = std::fs::read_dir(&folder) else {
            continue;
        };
        let mut paths: Vec<PathBuf> = entries
            .filter_map(Result::ok)
            .map(|entry| entry.path())
            .collect();

        paths.sort();

        let (subfolders, here): (Vec<PathBuf>, Vec<PathBuf>) =
            paths.into_iter().partition(|path| path.is_dir());

        for path in here.into_iter().filter(|path| matches(path)) {
            files.push(path);

            if files.len() >= limit {
                return files;
            }
        }

        folders.extend(subfolders.into_iter().rev());
    }

    files
}

pub fn stamp(file: &Path) -> Option<String> {
    let metadata = std::fs::metadata(file).ok()?;
    let modified = metadata
        .modified()
        .ok()?
        .duration_since(std::time::UNIX_EPOCH)
        .ok()?;

    Some(format!("{}:{}", metadata.len(), modified.as_nanos()))
}

pub fn stamp_all(presets: &mut [PresetInfo]) {
    for preset in presets {
        preset.file_stamp = preset.file.as_deref().map(Path::new).and_then(stamp);
    }
}

pub fn has_extension(path: &Path, extensions: &[impl AsRef<str>]) -> bool {
    extensions.is_empty()
        || path
            .extension()
            .and_then(|extension| extension.to_str())
            .is_some_and(|extension| {
                extensions
                    .iter()
                    .any(|wanted| extension.eq_ignore_ascii_case(wanted.as_ref()))
            })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_capped_walk_keeps_the_same_files_in_name_order() {
        let root = std::env::temp_dir().join(format!("nodaw-preset-walk-{}", std::process::id()));

        for (folder, file) in [("b", "2.x"), ("a", "1.x"), ("a/c", "3.x"), ("b", "skip.y")] {
            std::fs::create_dir_all(root.join(folder)).unwrap();
            std::fs::write(root.join(folder).join(file), b"").unwrap();
        }

        let matches = |path: &Path| has_extension(path, &["X"]);
        let names = |files: Vec<PathBuf>| -> Vec<String> {
            files
                .iter()
                .map(|file| {
                    file.strip_prefix(&root)
                        .unwrap()
                        .to_string_lossy()
                        .replace('\\', "/")
                })
                .collect()
        };

        assert_eq!(
            names(under(&root, matches, 10)),
            ["a/1.x", "a/c/3.x", "b/2.x"]
        );
        assert_eq!(names(under(&root, matches, 2)), ["a/1.x", "a/c/3.x"]);

        std::fs::remove_dir_all(&root).unwrap();
    }
}

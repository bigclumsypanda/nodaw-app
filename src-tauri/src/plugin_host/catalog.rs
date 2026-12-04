use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use nodaw_plugin_ipc::client::{fingerprint, folders_fingerprint, scan, Blocklist, ScanError};
use nodaw_plugin_ipc::control::ScanReport;
use nodaw_plugin_ipc::timeouts::{is_yabridge, Timeouts};
use serde::{Deserialize, Serialize};

const PARALLEL_SCANS: usize = 4;
const MAX_DEPTH: usize = 4;
const MAX_FILES: usize = 512;

const SCAN_FORMAT: u32 = 2;

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
struct ScanCache {
    #[serde(default)]
    format: u32,
    entries: BTreeMap<String, CachedScan>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
struct CachedScan {
    fingerprint: String,
    #[serde(default)]
    presets: String,
    report: ScanReport,
}

impl CachedScan {
    fn is_current(&self, file: &Path, folders: &mut FolderPrints) -> bool {
        Some(&self.fingerprint) == fingerprint(file).as_ref()
            && self.presets == folders.of(&self.report.preset_folders)
    }
}

#[derive(Default)]
struct FolderPrints(BTreeMap<Vec<String>, String>);

impl FolderPrints {
    fn of(&mut self, folders: &[String]) -> String {
        self.0
            .entry(folders.to_vec())
            .or_insert_with(|| folders_fingerprint(folders))
            .clone()
    }
}

pub fn reports(
    binary: &Path,
    cache_dir: &Path,
    folders: &[PathBuf],
    progress: &dyn Fn(usize, usize),
) -> Vec<ScanReport> {
    let folder = cache_dir.join("plugins");
    let cache_file = folder.join("scans.json");
    let blocklist_file = folder.join("blocklist.json");
    let mut cache: ScanCache = std::fs::read_to_string(&cache_file)
        .ok()
        .and_then(|text| serde_json::from_str::<ScanCache>(&text).ok())
        .filter(|cache| cache.format == SCAN_FORMAT)
        .unwrap_or(ScanCache {
            format: SCAN_FORMAT,
            entries: BTreeMap::new(),
        });
    let mut blocklist = Blocklist::load(&blocklist_file);
    let files: Vec<PathBuf> = plugin_files(folders)
        .into_iter()
        .filter(|file| super::bridge::allowed(file))
        .collect();
    let mut prints = FolderPrints::default();
    let stale: Vec<PathBuf> = files
        .iter()
        .filter(|file| !blocklist.contains(file))
        .filter(|file| {
            let key = file.to_string_lossy();

            cache
                .entries
                .get(key.as_ref())
                .is_none_or(|cached| !cached.is_current(file, &mut prints))
        })
        .cloned()
        .collect();

    let mut done = 0;
    let mut failures: BTreeMap<PathBuf, String> = BTreeMap::new();

    progress(0, stale.len());

    let (bridged, native): (Vec<PathBuf>, Vec<PathBuf>) =
        stale.iter().cloned().partition(|file| is_yabridge(file));
    let batches = native
        .chunks(PARALLEL_SCANS)
        .map(<[PathBuf]>::to_vec)
        .chain(bridged.into_iter().map(|file| vec![file]));

    for chunk in batches {
        let results: Vec<(PathBuf, Result<ScanReport, ScanError>)> = std::thread::scope(|scope| {
            let handles: Vec<_> = chunk
                .iter()
                .map(|file| {
                    scope.spawn(move || {
                        (
                            file.clone(),
                            scan(binary, file, Timeouts::for_file(file).scan),
                        )
                    })
                })
                .collect();

            handles
                .into_iter()
                .filter_map(|handle| handle.join().ok())
                .collect()
        });

        done += chunk.len();
        progress(done, stale.len());

        for (file, result) in results {
            let result = match result {
                Err(ScanError::Timeout(_)) => scan(binary, &file, Timeouts::for_file(&file).scan),
                other => other,
            };

            match result {
                Ok(report) => {
                    let fingerprint = fingerprint(&file).unwrap_or_default();
                    let presets = prints.of(&report.preset_folders);

                    cache.entries.insert(
                        file.to_string_lossy().into_owned(),
                        CachedScan {
                            fingerprint,
                            presets,
                            report,
                        },
                    );
                }
                Err(error @ (ScanError::Crashed(_) | ScanError::Timeout(_))) => {
                    log::warn!("plugin scan of {} failed: {error}", file.display());
                    blocklist.add(&file, &error.to_string());
                }
                Err(error) => {
                    log::warn!("plugin scan of {} failed: {error}", file.display());
                    cache.entries.remove(file.to_string_lossy().as_ref());
                    failures.insert(file.clone(), error.to_string());
                }
            }
        }
    }

    cache.entries.retain(|path, _| {
        files
            .iter()
            .any(|file| file.to_string_lossy() == path.as_str())
    });

    if std::fs::create_dir_all(&folder).is_ok() {
        let _ = std::fs::write(&cache_file, serde_json::to_vec(&cache).unwrap_or_default());
        let _ = blocklist.save(&blocklist_file);
    }

    files
        .iter()
        .filter_map(|file| current_report(file, &cache, &blocklist, failures.get(file)))
        .map(|mut report| {
            report.bridge = is_yabridge(Path::new(&report.path)).then(|| "yabridge".into());
            report
        })
        .collect()
}

fn current_report(
    file: &Path,
    cache: &ScanCache,
    blocklist: &Blocklist,
    failure: Option<&String>,
) -> Option<ScanReport> {
    let key = file.to_string_lossy();
    let cached = cache.entries.get(key.as_ref());
    let failed = |error: String| ScanReport {
        path: key.to_string(),
        plugins: Vec::new(),
        presets: Vec::new(),
        error: Some(error),
        bridge: None,
        preset_folders: Vec::new(),
    };

    if blocklist.contains(file) {
        let reason = blocklist
            .entries
            .get(key.as_ref())
            .map_or("the plugin crashed while scanning", |entry| {
                entry.reason.as_str()
            });
        let mut report =
            cached.map_or_else(|| failed(String::new()), |cached| cached.report.clone());

        report.presets.clear();
        report.error = Some(format!("blocklisted: {reason}"));

        for plugin in &mut report.plugins {
            plugin.error = Some(format!("blocklisted: {reason}"));
        }

        return Some(report);
    }

    if let Some(error) = failure {
        return Some(failed(error.clone()));
    }

    cached
        .filter(|cached| Some(&cached.fingerprint) == fingerprint(file).as_ref())
        .map(|cached| cached.report.clone())
}

pub fn unblock(cache_dir: &Path, file: &Path) -> Result<(), String> {
    let path = cache_dir.join("plugins").join("blocklist.json");
    let mut blocklist = Blocklist::load(&path);

    if blocklist
        .entries
        .remove(file.to_string_lossy().as_ref())
        .is_some()
    {
        blocklist.save(&path).map_err(|error| error.to_string())?;
    }

    Ok(())
}

pub fn default_folders() -> Vec<PathBuf> {
    let separator = if cfg!(windows) { ';' } else { ':' };
    let mut folders: Vec<PathBuf> = ["NODAW_CLAP_PATH", "CLAP_PATH", "NODAW_VST3_PATH"]
        .iter()
        .filter_map(|name| std::env::var(name).ok())
        .flat_map(|value| {
            value
                .split(separator)
                .filter(|part| !part.is_empty())
                .map(PathBuf::from)
                .collect::<Vec<_>>()
        })
        .collect();
    let home = std::env::var_os("HOME").map(PathBuf::from);

    if cfg!(target_os = "linux") {
        for format in ["clap", "vst3"] {
            folders.extend(home.as_ref().map(|home| home.join(format!(".{format}"))));
            folders.extend(
                [
                    format!("/usr/lib/{format}"),
                    format!("/usr/local/lib/{format}"),
                ]
                .map(PathBuf::from),
            );
        }
    } else if cfg!(target_os = "macos") {
        for format in ["CLAP", "VST3"] {
            folders.extend(
                home.as_ref()
                    .map(|home| home.join("Library/Audio/Plug-Ins").join(format)),
            );
            folders.push(PathBuf::from("/Library/Audio/Plug-Ins").join(format));
        }
    } else if cfg!(windows) {
        for (variable, suffix) in [
            ("COMMONPROGRAMFILES", &["CLAP"][..]),
            ("LOCALAPPDATA", &["Programs", "Common", "CLAP"][..]),
            ("COMMONPROGRAMFILES", &["VST3"][..]),
            ("LOCALAPPDATA", &["Programs", "Common", "VST3"][..]),
        ] {
            folders.extend(std::env::var_os(variable).map(|base| {
                suffix
                    .iter()
                    .fold(PathBuf::from(base), |path, part| path.join(part))
            }));
        }
    }

    folders
}

fn plugin_files(folders: &[PathBuf]) -> Vec<PathBuf> {
    let mut found = Vec::new();

    for folder in folders {
        walk(folder, 0, &mut found);
    }

    found.sort();
    found.dedup();
    found
}

fn walk(folder: &Path, depth: usize, found: &mut Vec<PathBuf>) {
    let Ok(entries) = std::fs::read_dir(folder) else {
        return;
    };

    for entry in entries.flatten() {
        if found.len() >= MAX_FILES {
            return;
        }

        let path = entry.path();

        if entry.file_name().to_string_lossy().starts_with('.') {
            continue;
        }

        let is_dir = entry.file_type().is_ok_and(|kind| kind.is_dir());
        let clap = path
            .extension()
            .is_some_and(|extension| extension.eq_ignore_ascii_case("clap"));
        let vst3 = path
            .extension()
            .is_some_and(|extension| extension.eq_ignore_ascii_case("vst3"));

        // CLAP bundle folders exist only on macOS; elsewhere a `.clap` folder is a vendor wrapper (TAL, Cardinal), searched.
        let clap_wrapper = clap && is_dir && !cfg!(target_os = "macos");

        if (clap || vst3) && !clap_wrapper {
            found.push(path);
        } else if depth < MAX_DEPTH && is_dir {
            walk(&path, depth + 1, found);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::plugin_files;

    #[test]
    fn plugin_files_are_found_inside_a_vendors_clap_folder_and_bundles_are_kept_whole() {
        let root = tempfile::tempdir().expect("temp");
        let wrapper = root.path().join("TAL-NoiseMaker.clap");
        let vst3 = root.path().join("Synth.vst3").join("Contents");

        std::fs::create_dir_all(&wrapper).expect("wrapper");
        std::fs::create_dir_all(&vst3).expect("vst3");
        std::fs::write(wrapper.join("TAL-NoiseMaker.clap"), b"dll").expect("plugin");
        std::fs::write(root.path().join(".Hidden.clap"), b"dll").expect("hidden");

        let found = plugin_files(&[root.path().to_path_buf()]);
        let mut expected = if cfg!(target_os = "macos") {
            vec![root.path().join("Synth.vst3"), wrapper]
        } else {
            vec![
                root.path().join("Synth.vst3"),
                wrapper.join("TAL-NoiseMaker.clap"),
            ]
        };

        expected.sort();
        assert_eq!(found, expected);
    }
}

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;

use tauri_plugin_http::reqwest;

use crate::content::manifest::{PackManifest, PACK_MANIFEST_FILE};
use crate::content::{ContentPackSummary, ContentStore};

use super::archive;
use super::index::{IndexFile, IndexPack};
use super::transfer::{io_error, Transfer};
use super::DownloadError;

pub const DOWNLOADS_DIR: &str = ".downloads";
const SPARE_BYTES: u64 = 256 * 1024 * 1024;

pub type JobProgress<'a> = dyn FnMut(&str, u64, u64) + Send + 'a;

pub struct PackDownload<'a> {
    pub root: &'a Path,
    pub pack: &'a IndexPack,
    pub client: &'a reqwest::Client,
    pub cancel: &'a AtomicBool,
}

impl PackDownload<'_> {
    pub async fn run(
        &self,
        progress: &mut JobProgress<'_>,
    ) -> Result<ContentPackSummary, DownloadError> {
        let folder = self.folder();

        fs::create_dir_all(&folder).map_err(|error| io_error(&error, &folder))?;
        self.check_space(&folder)?;

        let source = match &self.pack.manifest {
            Some(manifest) => {
                let files = folder.join("files");

                self.download_files(manifest, &files, progress).await?;
                Source::Files(files)
            }
            None => Source::Parts(self.download(&folder, progress).await?),
        };
        let extract = folder.join("extract");
        let root = self.root.to_path_buf();
        let pack = self.pack.clone();
        let mut forward = |phase: &str, done: u64, total: u64| progress(phase, done, total);

        forward("extract", 0, 1);

        let summary =
            tauri::async_runtime::spawn_blocking(move || install(&root, &pack, &source, &extract))
                .await
                .map_err(|error| {
                    DownloadError::Failed(format!("content worker failed: {error}"))
                })??;

        forward("install", 1, 1);
        let _ = fs::remove_dir_all(&folder);

        Ok(summary)
    }

    fn folder(&self) -> PathBuf {
        self.root.join(DOWNLOADS_DIR).join(format!(
            "{}-{}",
            self.pack.id,
            &self.pack.revision[..12]
        ))
    }

    fn check_space(&self, folder: &Path) -> Result<(), DownloadError> {
        let on_disk = bytes_under(folder);
        let needed = self
            .pack
            .download_bytes()
            .saturating_sub(on_disk)
            .saturating_add(self.pack.installed_bytes.saturating_mul(2))
            .saturating_add(SPARE_BYTES);
        let available = fs4::available_space(folder).map_err(|error| {
            DownloadError::Failed(format!("cannot read the free disk space: {error}"))
        })?;

        if available < needed {
            return Err(DownloadError::Failed(format!(
                "not enough disk space for {}: {} MB needed, {} MB free",
                self.pack.name,
                needed / 1_048_576,
                available / 1_048_576
            )));
        }

        Ok(())
    }

    async fn download(
        &self,
        folder: &Path,
        progress: &mut JobProgress<'_>,
    ) -> Result<Vec<PathBuf>, DownloadError> {
        let transfer = Transfer {
            client: self.client,
            cancel: self.cancel,
        };
        let total = self.pack.download_bytes();
        let mut finished = 0u64;
        let mut paths = Vec::with_capacity(self.pack.parts.len());

        for (index, part) in self.pack.parts.iter().enumerate() {
            if self.cancel.load(std::sync::atomic::Ordering::Relaxed) {
                return Err(DownloadError::Cancelled);
            }

            let path = folder.join(format!("part-{:03}", index + 1));

            transfer
                .fetch(part, &path, &mut |bytes| {
                    progress("download", finished + bytes, total)
                })
                .await?;
            finished += part.bytes;
            paths.push(path);
        }

        Ok(paths)
    }
}

impl PackDownload<'_> {
    async fn download_files(
        &self,
        manifest: &PackManifest,
        files: &Path,
        progress: &mut JobProgress<'_>,
    ) -> Result<(), DownloadError> {
        let transfer = Transfer {
            client: self.client,
            cancel: self.cancel,
        };
        let total = self.pack.download_bytes();
        let mut finished = 0u64;

        for file in &manifest.files {
            let target = files.join(&file.path);
            let parent = target.parent().unwrap_or(files);

            fs::create_dir_all(parent).map_err(|error| io_error(&error, parent))?;

            let urls = self
                .pack
                .sources
                .get(&file.path)
                .map_or(&[][..], Vec::as_slice);
            let mut failure = None;

            for url in urls {
                let source = IndexFile {
                    url: url.clone(),
                    bytes: file.bytes,
                    sha256: file.sha256.clone(),
                };

                match transfer
                    .fetch(&source, &target, &mut |bytes| {
                        progress("download", finished + bytes, total)
                    })
                    .await
                {
                    Ok(()) => {
                        failure = None;
                        break;
                    }
                    Err(DownloadError::Cancelled) => return Err(DownloadError::Cancelled),
                    Err(error) => failure = Some(error),
                }
            }

            if let Some(error) = failure {
                return Err(error);
            }

            finished += file.bytes;
        }

        Ok(())
    }
}

enum Source {
    Parts(Vec<PathBuf>),
    Files(PathBuf),
}

fn bytes_under(folder: &Path) -> u64 {
    fs::read_dir(folder)
        .map(|entries| {
            entries
                .flatten()
                .map(|entry| match entry.metadata() {
                    Ok(metadata) if metadata.is_dir() => bytes_under(&entry.path()),
                    Ok(metadata) => metadata.len(),
                    Err(_) => 0,
                })
                .sum()
        })
        .unwrap_or(0)
}

fn install(
    root: &Path,
    pack: &IndexPack,
    source: &Source,
    extract: &Path,
) -> Result<ContentPackSummary, DownloadError> {
    let assembled = match source {
        Source::Parts(parts) => {
            archive::extract(
                parts,
                extract,
                pack.installed_bytes.saturating_add(8 * 1024 * 1024),
            )?;

            extract.to_path_buf()
        }
        Source::Files(files) => {
            let manifest = pack
                .manifest
                .as_ref()
                .expect("a model pack has its manifest");
            let text = serde_json::to_string_pretty(manifest)
                .map_err(|error| DownloadError::Failed(error.to_string()))?;
            let path = files.join(PACK_MANIFEST_FILE);

            fs::write(&path, text).map_err(|error| io_error(&error, &path))?;

            files.clone()
        }
    };

    let store = ContentStore::new(root.to_path_buf());
    let manifest = store
        .validate_source(&assembled)
        .map_err(DownloadError::Failed)?;

    if manifest.id != pack.id || manifest.revision.as_deref() != Some(pack.revision.as_str()) {
        return Err(DownloadError::Failed(format!(
            "the downloaded archive holds `{}`, not `{}` at the indexed revision",
            manifest.id, pack.id
        )));
    }

    let summary = store
        .install_with_progress(&assembled, &mut |_, _| {})
        .map_err(DownloadError::Failed)?;
    let _ = fs::remove_dir_all(&assembled);

    Ok(summary)
}

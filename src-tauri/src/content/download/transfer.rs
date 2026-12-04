use std::fs::{self, File, OpenOptions};
use std::future::Future;
use std::io::{ErrorKind, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use sha2::{Digest, Sha256};
use tauri_plugin_http::reqwest;

use super::index::IndexFile;
use super::DownloadError;

const CANCEL_POLL: Duration = Duration::from_millis(100);
const STALL_TIMEOUT: Duration = Duration::from_secs(60);

pub struct Transfer<'a> {
    pub client: &'a reqwest::Client,
    pub cancel: &'a AtomicBool,
}

impl Transfer<'_> {
    pub async fn fetch(
        &self,
        file: &IndexFile,
        target: &Path,
        progress: &mut (dyn FnMut(u64) + Send),
    ) -> Result<(), DownloadError> {
        if verified(target, file)? {
            progress(file.bytes);

            return Ok(());
        }

        let partial = partial_path(target);
        let mut existing = fs::metadata(&partial).map(|meta| meta.len()).unwrap_or(0);

        if existing > file.bytes {
            remove(&partial)?;
            existing = 0;
        }

        if existing < file.bytes {
            self.receive(file, &partial, existing, progress).await?;
        }

        if !verified(&partial, file)? {
            remove(&partial)?;

            return Err(DownloadError::Failed(format!(
                "{} does not match the sha256 in the content index",
                file.url
            )));
        }

        fs::rename(&partial, target).map_err(|error| io_error(&error, target))
    }

    async fn receive(
        &self,
        file: &IndexFile,
        partial: &Path,
        existing: u64,
        progress: &mut (dyn FnMut(u64) + Send),
    ) -> Result<(), DownloadError> {
        let mut request = self.client.get(&file.url);

        if existing > 0 {
            request = request.header(reqwest::header::RANGE, format!("bytes={existing}-"));
        }

        let mut response = self
            .guard(request.send(), &file.url)
            .await?
            .map_err(|error| {
                DownloadError::Failed(format!("cannot reach {}: {error}", file.url))
            })?;
        let status = response.status();
        let resumed = status == reqwest::StatusCode::PARTIAL_CONTENT;

        if !status.is_success() {
            return Err(DownloadError::Failed(format!(
                "{} answered {status}",
                file.url
            )));
        }

        let mut output = OpenOptions::new()
            .create(true)
            .write(true)
            .append(resumed)
            .truncate(!resumed)
            .open(partial)
            .map_err(|error| io_error(&error, partial))?;
        let mut written = if resumed { existing } else { 0 };

        progress(written);

        while let Some(chunk) = self
            .guard(response.chunk(), &file.url)
            .await?
            .map_err(|error| {
                DownloadError::Failed(format!("download of {} broke off: {error}", file.url))
            })?
        {
            written += chunk.len() as u64;

            if written > file.bytes {
                drop(output);
                remove(partial)?;

                return Err(DownloadError::Failed(format!(
                    "{} is larger than the content index says",
                    file.url
                )));
            }

            output
                .write_all(&chunk)
                .map_err(|error| io_error(&error, partial))?;
            progress(written);
        }

        output.flush().map_err(|error| io_error(&error, partial))
    }

    async fn guard<T>(&self, step: impl Future<Output = T>, url: &str) -> Result<T, DownloadError> {
        let cancelled = async {
            while !self.cancel.load(Ordering::Relaxed) {
                tokio::time::sleep(CANCEL_POLL).await;
            }
        };

        tokio::select! {
            value = step => Ok(value),
            () = cancelled => Err(DownloadError::Cancelled),
            () = tokio::time::sleep(STALL_TIMEOUT) => Err(DownloadError::Failed(format!(
                "{url} sent nothing for {} s; try again to resume",
                STALL_TIMEOUT.as_secs()
            ))),
        }
    }
}

fn verified(path: &Path, file: &IndexFile) -> Result<bool, DownloadError> {
    let Ok(metadata) = fs::metadata(path) else {
        return Ok(false);
    };

    if metadata.len() != file.bytes {
        return Ok(false);
    }

    let mut input = File::open(path).map_err(|error| io_error(&error, path))?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; 1024 * 1024];

    loop {
        let read = input
            .read(&mut buffer)
            .map_err(|error| io_error(&error, path))?;

        if read == 0 {
            break;
        }

        hasher.update(&buffer[..read]);
    }

    Ok(format!("{:x}", hasher.finalize()) == file.sha256)
}

fn partial_path(target: &Path) -> PathBuf {
    let mut name = target.file_name().unwrap_or_default().to_os_string();

    name.push(".part");
    target.with_file_name(name)
}

fn remove(path: &Path) -> Result<(), DownloadError> {
    match fs::remove_file(path) {
        Err(error) if error.kind() != ErrorKind::NotFound => Err(io_error(&error, path)),
        _ => Ok(()),
    }
}

pub fn io_error(error: &std::io::Error, path: &Path) -> DownloadError {
    if error.kind() == ErrorKind::StorageFull {
        return DownloadError::Failed(format!("the disk is full while writing {}", path.display()));
    }

    DownloadError::Failed(format!("cannot write {}: {error}", path.display()))
}

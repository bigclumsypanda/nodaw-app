use std::fs::{self, File};
use std::io::{self, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

use zip::ZipArchive;

use crate::content::manifest::{validate_relative_path, MAX_FILE_BYTES, PACK_MANIFEST_FILE};

use super::transfer::io_error;
use super::DownloadError;

struct SplitReader {
    parts: Vec<(File, u64)>,
    length: u64,
    position: u64,
}

impl SplitReader {
    fn open(paths: &[PathBuf]) -> io::Result<Self> {
        let mut parts = Vec::with_capacity(paths.len());
        let mut length = 0;

        for path in paths {
            let file = File::open(path)?;
            let size = file.metadata()?.len();

            length += size;
            parts.push((file, size));
        }

        Ok(Self {
            parts,
            length,
            position: 0,
        })
    }
}

impl Read for SplitReader {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        let mut offset = self.position;

        for (file, size) in &mut self.parts {
            if offset >= *size {
                offset -= *size;
                continue;
            }

            file.seek(SeekFrom::Start(offset))?;

            let available = (*size - offset).min(buffer.len() as u64) as usize;
            let read = file.read(&mut buffer[..available])?;

            self.position += read as u64;

            return Ok(read);
        }

        Ok(0)
    }
}

impl Seek for SplitReader {
    fn seek(&mut self, from: SeekFrom) -> io::Result<u64> {
        let target = match from {
            SeekFrom::Start(offset) => Some(offset),
            SeekFrom::End(delta) => self.length.checked_add_signed(delta),
            SeekFrom::Current(delta) => self.position.checked_add_signed(delta),
        };

        self.position = target
            .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "seek before the start"))?;

        Ok(self.position)
    }
}

pub fn extract(parts: &[PathBuf], destination: &Path, max_bytes: u64) -> Result<(), DownloadError> {
    let reader = SplitReader::open(parts).map_err(|error| {
        DownloadError::Failed(format!("cannot open the downloaded archive: {error}"))
    })?;
    let mut archive = ZipArchive::new(reader).map_err(|error| {
        DownloadError::Failed(format!(
            "the downloaded archive is not a valid zip: {error}"
        ))
    })?;
    let mut written = 0u64;

    if destination.exists() {
        fs::remove_dir_all(destination).map_err(|error| io_error(&error, destination))?;
    }

    fs::create_dir_all(destination).map_err(|error| io_error(&error, destination))?;

    for index in 0..archive.len() {
        let mut entry = archive
            .by_index(index)
            .map_err(|error| DownloadError::Failed(format!("cannot read the archive: {error}")))?;

        if entry.is_dir() {
            continue;
        }

        let name = entry.name().to_owned();

        if entry.is_symlink() {
            return Err(DownloadError::Failed(format!(
                "the archive entry `{name}` is a link"
            )));
        }

        let relative = entry_path(&name)?;
        let size = entry.size();

        written = written.saturating_add(size);

        if size > MAX_FILE_BYTES || written > max_bytes {
            return Err(DownloadError::Failed(
                "the downloaded archive is larger than the content index says".into(),
            ));
        }

        let target = destination.join(&relative);

        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(|error| io_error(&error, parent))?;
        }

        let mut output = File::create(&target).map_err(|error| io_error(&error, &target))?;
        // `take` bounds a lying entry header: no more than it declared is written.
        let copied = io::copy(&mut (&mut entry).take(size), &mut output)
            .map_err(|error| io_error(&error, &target))?;

        if copied != size {
            return Err(DownloadError::Failed(format!(
                "the archive entry `{name}` is truncated"
            )));
        }
    }

    Ok(())
}

fn entry_path(name: &str) -> Result<PathBuf, DownloadError> {
    if name == PACK_MANIFEST_FILE {
        return Ok(PathBuf::from(name));
    }

    validate_relative_path(name)
        .map_err(|error| DownloadError::Failed(format!("unsafe archive entry: {error}")))
}

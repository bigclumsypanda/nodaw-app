use std::fs::File;
use std::io::{self, Read};
use std::path::Path;

const TEMP_NAME_ATTEMPTS: usize = 32;
const TEMP_RANDOM_BYTES: usize = 16;

pub fn read_binary_file(path: &Path, max_bytes: Option<u64>) -> io::Result<(Vec<u8>, u64)> {
    #[cfg(unix)]
    {
        unix::read_binary_file(path, max_bytes)
    }

    #[cfg(windows)]
    {
        windows::read_binary_file(path, max_bytes)
    }

    #[cfg(not(any(unix, windows)))]
    {
        portable::read_binary_file(path, max_bytes)
    }
}

pub fn atomic_write(path: &Path, data: &[u8]) -> io::Result<()> {
    #[cfg(unix)]
    {
        unix::atomic_write(path, data)
    }

    #[cfg(windows)]
    {
        windows::atomic_write(path, data)
    }

    #[cfg(not(any(unix, windows)))]
    {
        portable::atomic_write(path, data)
    }
}

pub fn write_new(path: &Path, data: &[u8]) -> io::Result<()> {
    #[cfg(unix)]
    {
        unix::write_new(path, data)
    }

    #[cfg(windows)]
    {
        windows::write_new(path, data)
    }

    #[cfg(not(any(unix, windows)))]
    {
        portable::write_new(path, data)
    }
}

pub fn ensure_directory(path: &Path) -> io::Result<()> {
    #[cfg(unix)]
    {
        unix::ensure_directory(path)
    }

    #[cfg(windows)]
    {
        windows::ensure_directory(path)
    }

    #[cfg(not(any(unix, windows)))]
    {
        portable::ensure_directory(path)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DirectoryEntryKind {
    File,
    Directory,
    Symlink,
    Other,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DirectoryEntry {
    pub name: std::ffi::OsString,
    pub kind: DirectoryEntryKind,
}

// A canonical path is not a safe handle: a component may be swapped for a symlink after authorization.
pub fn read_directory(path: &Path) -> io::Result<Vec<DirectoryEntry>> {
    #[cfg(unix)]
    {
        unix::read_directory(path)
    }

    #[cfg(windows)]
    {
        windows::read_directory(path)
    }

    #[cfg(not(any(unix, windows)))]
    {
        portable::read_directory(path)
    }
}

#[allow(dead_code)]
pub fn rename(from: &Path, to: &Path) -> io::Result<()> {
    #[cfg(unix)]
    {
        unix::rename(from, to)
    }

    #[cfg(windows)]
    {
        windows::rename(from, to)
    }

    #[cfg(not(any(unix, windows)))]
    {
        portable::rename(from, to)
    }
}

pub fn rename_noreplace(from: &Path, to: &Path) -> io::Result<()> {
    #[cfg(unix)]
    {
        unix::rename_noreplace(from, to)
    }

    #[cfg(windows)]
    {
        windows::rename_noreplace(from, to)
    }

    #[cfg(not(any(unix, windows)))]
    {
        portable::rename_noreplace(from, to)
    }
}

#[allow(clippy::io_other_error)]
fn random_temp_name() -> io::Result<String> {
    let mut random = [0_u8; TEMP_RANDOM_BYTES];
    getrandom::fill(&mut random).map_err(|error| {
        io::Error::new(
            io::ErrorKind::Other,
            format!("operating-system randomness unavailable: {error}"),
        )
    })?;

    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut name = String::with_capacity(7 + TEMP_RANDOM_BYTES * 2 + 4);
    name.push_str(".nodaw-");
    for byte in random {
        name.push(HEX[(byte >> 4) as usize] as char);
        name.push(HEX[(byte & 0x0f) as usize] as char);
    }
    name.push_str(".tmp");
    Ok(name)
}

fn read_bytes_from_file(mut file: File, max_bytes: Option<u64>) -> io::Result<(Vec<u8>, u64)> {
    if let Some(limit) = max_bytes {
        if file.metadata()?.len() > limit {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                format!("file exceeds the {limit} byte read limit"),
            ));
        }
    }

    let mut bytes = Vec::new();
    match max_bytes {
        Some(limit) => {
            file.take(limit.saturating_add(1)).read_to_end(&mut bytes)?;
            if bytes.len() as u64 > limit {
                return Err(io::Error::new(
                    io::ErrorKind::InvalidData,
                    format!("file exceeds the {limit} byte read limit"),
                ));
            }
        }
        None => {
            file.read_to_end(&mut bytes)?;
        }
    }

    let size = bytes.len() as u64;
    Ok((bytes, size))
}

mod open_url;
#[cfg(not(any(unix, windows)))]
mod portable;
pub mod sparse;
#[cfg(test)]
mod tests;
#[cfg(unix)]
mod unix;
#[cfg(windows)]
mod windows;

pub use open_url::open_in_browser;

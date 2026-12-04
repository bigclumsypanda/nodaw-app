// Checked on Linux (ext4, tmpfs); macOS by cross-compiling only.

use std::fs::{File, Metadata};
use std::io;
use std::os::unix::fs::MetadataExt;
use std::path::Path;

pub fn mark_sparse(_file: &File) -> io::Result<()> {
    Ok(())
}

pub fn allocated_len(_path: &Path, metadata: &Metadata) -> u64 {
    metadata.blocks() * 512
}

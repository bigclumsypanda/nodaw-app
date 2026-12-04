use std::fs::{File, Metadata};
use std::io;
use std::path::Path;

pub fn mark_sparse(_file: &File) -> io::Result<()> {
    Ok(())
}

pub fn allocated_len(_path: &Path, metadata: &Metadata) -> u64 {
    metadata.len()
}

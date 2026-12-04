use std::fs::{File, Metadata};
use std::io::{self, Seek, SeekFrom, Write};
use std::path::Path;

#[cfg_attr(unix, path = "unix.rs")]
#[cfg_attr(windows, path = "windows.rs")]
#[cfg_attr(not(any(unix, windows)), path = "other.rs")]
mod sys;

const BLOCK: u64 = 64 * 1024;

pub fn allocated_len(path: &Path, metadata: &Metadata) -> u64 {
    sys::allocated_len(path, metadata)
}

pub struct SparseWriter {
    file: File,
    buffer: Vec<u8>,
    start: u64,
    cursor: u64,
    end: u64,
}

impl SparseWriter {
    pub fn new(file: File) -> io::Result<Self> {
        sys::mark_sparse(&file)?;

        Ok(Self {
            file,
            buffer: Vec::with_capacity(BLOCK as usize),
            start: 0,
            cursor: 0,
            end: 0,
        })
    }

    fn drain(&mut self, length: usize) -> io::Result<()> {
        let hole = length as u64 == BLOCK
            && self.start.is_multiple_of(BLOCK)
            && self.buffer[..length].iter().all(|byte| *byte == 0);

        if !hole {
            if self.cursor != self.start {
                self.file.seek(SeekFrom::Start(self.start))?;
            }

            self.file.write_all(&self.buffer[..length])?;
            self.cursor = self.start + length as u64;
        }

        self.start += length as u64;
        self.end = self.end.max(self.start);
        self.buffer.drain(..length);

        Ok(())
    }

    fn settle(&mut self) -> io::Result<()> {
        if !self.buffer.is_empty() {
            self.drain(self.buffer.len())?;
        }

        if self.file.metadata()?.len() < self.end {
            self.file.set_len(self.end)?;
        }

        Ok(())
    }
}

impl Write for SparseWriter {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        self.buffer.extend_from_slice(bytes);

        while self.buffer.len() as u64 >= BLOCK - self.start % BLOCK {
            let length = (BLOCK - self.start % BLOCK) as usize;

            self.drain(length)?;
        }

        Ok(bytes.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        self.settle()?;
        self.file.flush()
    }
}

impl Seek for SparseWriter {
    fn seek(&mut self, to: SeekFrom) -> io::Result<u64> {
        let here = self.start + self.buffer.len() as u64;
        let target = match to {
            SeekFrom::Start(offset) => Some(offset),
            SeekFrom::Current(delta) => here.checked_add_signed(delta),
            SeekFrom::End(delta) => self.end.max(here).checked_add_signed(delta),
        }
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "seek before the start"))?;

        self.settle()?;
        self.start = target;

        Ok(target)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;

    #[test]
    fn a_sparse_file_reads_back_exactly_what_was_written() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("stem.bin");
        let mut expected = vec![7u8; 1000];

        expected.extend(vec![0u8; 3 * BLOCK as usize]);
        expected.extend(vec![9u8; 5000]);
        expected.extend(vec![0u8; 2 * BLOCK as usize]);

        {
            let mut writer =
                SparseWriter::new(File::create(&path).expect("create")).expect("sparse");

            for chunk in expected.chunks(777) {
                writer.write_all(chunk).expect("write");
            }

            writer.seek(SeekFrom::Start(4)).expect("seek");
            writer.write_all(&[1, 2, 3, 4]).expect("header");
            writer.flush().expect("flush");
        }

        expected[4..8].copy_from_slice(&[1, 2, 3, 4]);

        let mut read = Vec::new();

        File::open(&path)
            .expect("open")
            .read_to_end(&mut read)
            .expect("read");

        assert_eq!(read, expected);

        let metadata = std::fs::metadata(&path).expect("metadata");

        assert_eq!(metadata.len(), expected.len() as u64);
        assert!(allocated_len(&path, &metadata) <= metadata.len());
    }
}

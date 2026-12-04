use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Component, Path, PathBuf};

const MAX_UNPACKED_BYTES: u64 = 4 << 30;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ArchiveKind {
    Zip,
    TarGz,
    TarXz,
    SevenZip,
    Deb,
}

impl ArchiveKind {
    pub fn parse(name: &str) -> Option<Self> {
        match name {
            "zip" => Some(Self::Zip),
            "tar.gz" | "tgz" => Some(Self::TarGz),
            "tar.xz" | "txz" => Some(Self::TarXz),
            "7z" => Some(Self::SevenZip),
            "deb" => Some(Self::Deb),
            _ => None,
        }
    }

    pub fn of_file(path: &Path) -> Option<Self> {
        let name = path.file_name()?.to_string_lossy().to_lowercase();

        [".tar.gz", ".tgz", ".tar.xz", ".txz", ".zip", ".7z", ".deb"]
            .iter()
            .find(|suffix| name.ends_with(*suffix))
            .and_then(|suffix| Self::parse(suffix.trim_start_matches('.')))
    }
}

pub struct Selection<'a> {
    pub wanted: &'a [String],
}

impl Selection<'_> {
    fn place(&self, name: &str) -> Option<PathBuf> {
        let name = name.trim_start_matches("./");

        if self.wanted.is_empty() {
            let parts: Vec<&str> = name.split('/').collect();
            let hidden = parts
                .iter()
                .any(|part| (part.starts_with('.') && *part != "..") || *part == "__MACOSX");
            let bundle = parts
                .iter()
                .any(|part| part.ends_with(".clap") || part.ends_with(".vst3"));

            return (bundle && !hidden).then(|| PathBuf::from(name));
        }

        self.wanted
            .iter()
            .map(|wanted| wanted.trim_start_matches("./").trim_end_matches('/'))
            .any(|wanted| name == wanted || name.starts_with(&format!("{wanted}/")))
            .then(|| PathBuf::from(name))
    }
}

pub fn extract(
    archive: &Path,
    kind: ArchiveKind,
    selection: &Selection<'_>,
    staging: &Path,
) -> Result<(), String> {
    if staging.exists() {
        fs::remove_dir_all(staging).map_err(|error| error.to_string())?;
    }

    fs::create_dir_all(staging).map_err(|error| error.to_string())?;

    let mut writer = EntryWriter {
        staging,
        selection,
        written: 0,
    };
    let file = File::open(archive).map_err(|error| format!("cannot open the download: {error}"))?;
    let decoded = staging.with_extension("tar");
    let result = match kind {
        ArchiveKind::Zip => writer.zip(file),
        ArchiveKind::TarGz => writer.tar(flate2::read::GzDecoder::new(io::BufReader::new(file))),
        ArchiveKind::TarXz => {
            xz_file(io::BufReader::new(file), &decoded).and_then(|tar| writer.tar(tar))
        }
        ArchiveKind::SevenZip => writer.seven_zip(archive),
        ArchiveKind::Deb => writer.deb(file, &decoded),
    };

    let _ = fs::remove_file(&decoded);

    result
}

// Decoded to a bounded file: lzma-rs has no streaming reader, and a picked file must not fill memory.
fn xz_file(mut input: impl io::BufRead, target: &Path) -> Result<io::BufReader<File>, String> {
    let output = File::create(target).map_err(|error| error.to_string())?;
    let mut bounded = BoundedWriter {
        inner: io::BufWriter::new(output),
        left: MAX_UNPACKED_BYTES,
    };

    lzma_rs::xz_decompress(&mut input, &mut bounded)
        .map_err(|error| format!("cannot unpack the xz archive: {error}"))?;
    io::Write::flush(&mut bounded).map_err(|error| error.to_string())?;

    File::open(target)
        .map(io::BufReader::new)
        .map_err(|error| error.to_string())
}

struct BoundedWriter<W> {
    inner: W,
    left: u64,
}

impl<W: io::Write> io::Write for BoundedWriter<W> {
    fn write(&mut self, data: &[u8]) -> io::Result<usize> {
        let size = data.len() as u64;

        if size > self.left {
            return Err(io::Error::other("the archive unpacks to more than 4 GiB"));
        }

        self.left -= size;
        self.inner.write_all(data)?;

        Ok(data.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        self.inner.flush()
    }
}

struct EntryWriter<'a> {
    staging: &'a Path,
    selection: &'a Selection<'a>,
    written: u64,
}

impl EntryWriter<'_> {
    fn zip(&mut self, file: File) -> Result<(), String> {
        let mut archive = zip::ZipArchive::new(file)
            .map_err(|error| format!("the download is not a valid zip: {error}"))?;

        for index in 0..archive.len() {
            let mut entry = archive
                .by_index(index)
                .map_err(|error| format!("cannot read the zip: {error}"))?;

            if entry.is_dir() {
                continue;
            }

            let name = entry.name().to_owned();

            if entry.is_symlink() {
                return Err(format!("the archive entry `{name}` is a link"));
            }

            let size = entry.size();

            self.write(&name, size, &mut entry)?;
        }

        Ok(())
    }

    fn tar(&mut self, input: impl Read) -> Result<(), String> {
        let mut archive = tar::Archive::new(input);

        for entry in archive
            .entries()
            .map_err(|error| format!("cannot read the archive: {error}"))?
        {
            let mut entry = entry.map_err(|error| format!("cannot read the archive: {error}"))?;
            let name = entry
                .path()
                .map_err(|error| error.to_string())?
                .to_string_lossy()
                .into_owned();
            let kind = entry.header().entry_type();

            if kind.is_dir() {
                continue;
            }

            if kind.is_symlink() || kind.is_hard_link() {
                if self.selection.place(&name).is_some() {
                    return Err(format!("the archive entry `{name}` is a link"));
                }

                continue;
            }

            if !kind.is_file() {
                continue;
            }

            let size = entry.size();

            self.write(&name, size, &mut entry)?;
        }

        Ok(())
    }

    fn seven_zip(&mut self, path: &Path) -> Result<(), String> {
        let mut reader = sevenz_rust2::ArchiveReader::open(path, sevenz_rust2::Password::empty())
            .map_err(|error| format!("cannot read the 7z archive: {error}"))?;
        let mut failure = None;

        reader
            .for_each_entries(|entry, data| {
                if entry.is_directory() || !entry.has_stream() {
                    return Ok(true);
                }

                if self.selection.place(entry.name()).is_none() {
                    io::copy(data, &mut io::sink())?;

                    return Ok(true);
                }

                if let Err(error) = self.write(entry.name(), entry.size(), data) {
                    failure = Some(error);

                    return Ok(false);
                }

                Ok(true)
            })
            .map_err(|error| format!("cannot unpack the 7z archive: {error}"))?;

        failure.map_or(Ok(()), Err)
    }

    fn deb(&mut self, file: File, decoded: &Path) -> Result<(), String> {
        let mut archive = ar::Archive::new(file);

        while let Some(member) = archive.next_entry() {
            let mut member = member.map_err(|error| format!("cannot read the package: {error}"))?;
            let name = String::from_utf8_lossy(member.header().identifier()).into_owned();

            match name.as_str() {
                "data.tar" => return self.tar(&mut member),
                "data.tar.xz" => {
                    return self.tar(xz_file(io::BufReader::new(&mut member), decoded)?)
                }
                "data.tar.gz" => return self.tar(flate2::read::GzDecoder::new(&mut member)),
                "data.tar.zst" => {
                    let zstd = ruzstd::decoding::StreamingDecoder::new(&mut member)
                        .map_err(|error| format!("cannot unpack the package: {error}"))?;

                    return self.tar(zstd);
                }
                _ => {}
            }
        }

        Err("the package holds no data.tar".into())
    }

    fn write(&mut self, name: &str, size: u64, data: &mut dyn Read) -> Result<(), String> {
        let Some(relative) = self.selection.place(name) else {
            return Ok(());
        };

        if relative
            .components()
            .any(|part| !matches!(part, Component::Normal(_)))
        {
            return Err(format!("unsafe archive entry `{name}`"));
        }

        self.written = self.written.saturating_add(size);

        if self.written > MAX_UNPACKED_BYTES {
            return Err("the archive unpacks to more than 4 GiB".into());
        }

        let target = self.staging.join(&relative);

        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(|error| error.to_string())?;
        }

        let mut output = File::create(&target)
            .map_err(|error| format!("cannot write {}: {error}", target.display()))?;
        // `take` bounds a lying header: no more than it declared is written.
        let copied =
            io::copy(&mut data.take(size), &mut output).map_err(|error| error.to_string())?;

        if copied != size {
            return Err(format!("the archive entry `{name}` is truncated"));
        }

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;

            fs::set_permissions(&target, fs::Permissions::from_mode(0o755))
                .map_err(|error| error.to_string())?;
        }

        Ok(())
    }
}

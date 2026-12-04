use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Path, PathBuf};

use zip::ZipArchive;

use super::drumgizmo;
use super::library_path::{resolve, MAX_LIBRARY_PATH_DEPTH};

const MAX_WALK_DEPTH: usize = 10;
const MAX_WALK_ENTRIES: usize = 400_000;
pub const MAX_INSTRUMENT_FILES: usize = 1_024;
const MAX_UNPACKED_BYTES: u64 = 16 * 1024 * 1024 * 1024;
const MAX_ARCHIVE_ENTRIES: usize = 200_000;

#[derive(Debug, Clone, PartialEq)]
pub enum InstrumentFile {
    Sfz(String),
    SoundFont(String),
    Decent(String),
    Multisample(String),
}

#[derive(Debug)]
pub struct LibrarySource {
    pub root: PathBuf,
    pub unpacked: bool,
    pub name: String,
    pub format: &'static str,
    pub instruments: Vec<InstrumentFile>,
    pub notes: Vec<String>,
}

pub fn open(source: &Path, unpack_to: &Path) -> Result<LibrarySource, String> {
    let metadata = fs::metadata(source)
        .map_err(|error| format!("cannot read `{}`: {error}", source.display()))?;
    let stem = source
        .file_stem()
        .map(|stem| stem.to_string_lossy().into_owned())
        .unwrap_or_else(|| "Library".into());
    let extension = source
        .extension()
        .map(|extension| extension.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();

    if metadata.is_dir() {
        if let Some(kit) = drumgizmo::kit_in(source) {
            return drumgizmo_kit(&kit, unpack_to, stem);
        }

        return walk(source.to_path_buf(), false, stem);
    }

    let parent = source
        .parent()
        .ok_or("the file has no folder")?
        .to_path_buf();
    let file_name = source
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default();
    let single = |instrument: InstrumentFile, format: &'static str| LibrarySource {
        root: parent.clone(),
        unpacked: false,
        name: stem.clone(),
        format,
        instruments: vec![instrument],
        notes: Vec::new(),
    };

    match extension.as_str() {
        "sfz" => Ok(single(InstrumentFile::Sfz(file_name), "sfz")),
        "sf2" => Ok(single(InstrumentFile::SoundFont(file_name), "sf2")),
        "dspreset" => Ok(single(InstrumentFile::Decent(file_name), "decent")),
        "dslibrary" | "multisample" | "zip" => {
            unpack(source, unpack_to)?;

            walk(unpack_to.to_path_buf(), true, stem)
        }
        "dsproduct" => Err("this Decent Sampler library is encrypted; open it in the Decent Sampler plugin (NoDAW hosts plugins on the Plugins page)".into()),
        "xml" if file_name.eq_ignore_ascii_case("multisample.xml") => Ok(single(InstrumentFile::Multisample(String::new()), "multisample")),
        "xml" if drumgizmo::is_kit(source) => drumgizmo_kit(source, unpack_to, stem),
        _ => Err(format!("`{file_name}` is no SFZ, SoundFont, Decent Sampler or Bitwig multisample file")),
    }
}

fn drumgizmo_kit(kit: &Path, unpack_to: &Path, name: String) -> Result<LibrarySource, String> {
    fs::create_dir_all(unpack_to).map_err(|error| error.to_string())?;

    let converted = drumgizmo::convert(kit, unpack_to)?;
    let file = "kit.sfz".to_owned();

    fs::write(unpack_to.join(&file), &converted.sfz).map_err(|error| error.to_string())?;

    Ok(LibrarySource {
        root: unpack_to.to_path_buf(),
        unpacked: true,
        name,
        format: "drumgizmo",
        instruments: vec![InstrumentFile::Sfz(file)],
        notes: converted.notes,
    })
}

pub fn widen(source: &LibrarySource) -> Option<LibrarySource> {
    if source.unpacked || source.instruments.is_empty() {
        return None;
    }

    let folder = source.root.file_name()?.to_string_lossy().into_owned();
    let home = std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from);
    // Never wider than a folder of its own: not the home folder, not a top-level one.
    let root = source
        .root
        .parent()
        .filter(|parent| parent.components().count() >= 3 && Some(parent.to_path_buf()) != home)?
        .to_path_buf();
    let through = |path: &String| {
        if path.is_empty() {
            folder.clone()
        } else {
            format!("{folder}/{path}")
        }
    };
    let instruments = source
        .instruments
        .iter()
        .map(|instrument| match instrument {
            InstrumentFile::Sfz(path) => InstrumentFile::Sfz(through(path)),
            InstrumentFile::SoundFont(path) => InstrumentFile::SoundFont(through(path)),
            InstrumentFile::Decent(path) => InstrumentFile::Decent(through(path)),
            InstrumentFile::Multisample(path) => InstrumentFile::Multisample(through(path)),
        })
        .collect();

    Some(LibrarySource {
        root,
        unpacked: false,
        name: source.name.clone(),
        format: source.format,
        instruments,
        notes: Vec::new(),
    })
}

fn walk(root: PathBuf, unpacked: bool, name: String) -> Result<LibrarySource, String> {
    let root = dunce::canonicalize(&root)
        .map_err(|error| format!("cannot open `{}`: {error}", root.display()))?;
    let mut instruments = Vec::new();
    let mut notes = Vec::new();
    let mut seen = 0usize;
    let mut stack = vec![(root.clone(), 0usize)];

    while let Some((folder, depth)) = stack.pop() {
        let Ok(entries) = fs::read_dir(&folder) else {
            continue;
        };
        let mut entries: Vec<_> = entries.flatten().collect();

        entries.sort_by_key(|entry| entry.file_name());

        for entry in entries {
            seen += 1;

            if seen > MAX_WALK_ENTRIES {
                notes.push("the folder is very large; only its first part was searched".into());
                stack.clear();
                break;
            }

            let Ok(kind) = entry.file_type() else {
                continue;
            };
            let path = entry.path();
            let file_name = entry.file_name().to_string_lossy().into_owned();

            if file_name.starts_with('.') || file_name == "__MACOSX" {
                continue;
            }

            if kind.is_dir() {
                let fragments = ["include", "includes", "module", "modules"]
                    .iter()
                    .any(|name| file_name.eq_ignore_ascii_case(name));

                if !fragments && depth < MAX_WALK_DEPTH.min(MAX_LIBRARY_PATH_DEPTH) {
                    stack.push((path, depth + 1));
                }

                continue;
            }

            let Some(relative) = path
                .strip_prefix(&root)
                .ok()
                .map(|relative| relative.to_string_lossy().replace('\\', "/"))
            else {
                continue;
            };
            let extension = Path::new(&file_name)
                .extension()
                .map(|extension| extension.to_string_lossy().to_ascii_lowercase())
                .unwrap_or_default();
            let instrument = match extension.as_str() {
                "sfz" => Some(InstrumentFile::Sfz(relative)),
                "sf2" => Some(InstrumentFile::SoundFont(relative)),
                "dspreset" => Some(InstrumentFile::Decent(relative)),
                _ if file_name.eq_ignore_ascii_case("multisample.xml") => {
                    Some(InstrumentFile::Multisample(
                        super::library_path::folder_of(&relative).to_owned(),
                    ))
                }
                "dslibrary" | "multisample" | "dsproduct" => {
                    notes.push(format!("`{relative}` is an archive: add it on its own"));
                    None
                }
                _ => None,
            };

            if let Some(instrument) = instrument {
                if instruments.len() >= MAX_INSTRUMENT_FILES {
                    notes.push(format!(
                        "only the first {MAX_INSTRUMENT_FILES} instruments were added"
                    ));
                    stack.clear();
                    break;
                }

                instruments.push(instrument);
            }
        }
    }

    if instruments.is_empty() {
        return Err(
            "no SFZ, SoundFont, Decent Sampler or Bitwig multisample instrument was found there"
                .into(),
        );
    }

    instruments.sort_by(|left, right| format!("{left:?}").cmp(&format!("{right:?}")));

    let format = format_of(&instruments);

    Ok(LibrarySource {
        root,
        unpacked,
        name,
        format,
        instruments,
        notes,
    })
}

fn format_of(instruments: &[InstrumentFile]) -> &'static str {
    let kind = |instrument: &InstrumentFile| match instrument {
        InstrumentFile::Sfz(_) => "sfz",
        InstrumentFile::SoundFont(_) => "sf2",
        InstrumentFile::Decent(_) => "decent",
        InstrumentFile::Multisample(_) => "multisample",
    };
    let first = instruments.first().map_or("mixed", kind);

    if instruments
        .iter()
        .all(|instrument| kind(instrument) == first)
    {
        first
    } else {
        "mixed"
    }
}

fn unpack(archive: &Path, destination: &Path) -> Result<(), String> {
    let file = File::open(archive)
        .map_err(|error| format!("cannot open `{}`: {error}", archive.display()))?;
    let mut zip = ZipArchive::new(file)
        .map_err(|error| format!("`{}` is not a zip archive: {error}", archive.display()))?;

    if zip.len() > MAX_ARCHIVE_ENTRIES {
        return Err("the archive holds too many files".into());
    }

    fs::create_dir_all(destination).map_err(|error| error.to_string())?;

    let mut written = 0u64;

    for index in 0..zip.len() {
        let mut entry = zip
            .by_index(index)
            .map_err(|error| format!("cannot read the archive: {error}"))?;

        if entry.is_dir() || entry.name().starts_with("__MACOSX/") {
            continue;
        }

        if entry.is_symlink() {
            return Err(format!("the archive entry `{}` is a link", entry.name()));
        }

        let relative =
            resolve("", entry.name()).map_err(|error| format!("unsafe archive entry: {error}"))?;
        let size = entry.size();

        written = written.saturating_add(size);

        if written > MAX_UNPACKED_BYTES {
            return Err("the archive unpacks to more than 16 GiB".into());
        }

        let target = destination.join(&relative);

        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(|error| error.to_string())?;
        }

        let mut output =
            File::create(&target).map_err(|error| format!("cannot write `{relative}`: {error}"))?;
        let copied = io::copy(&mut (&mut entry).take(size), &mut output)
            .map_err(|error| format!("cannot unpack `{relative}`: {error}"))?;

        if copied != size {
            return Err(format!("the archive entry `{relative}` is truncated"));
        }
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use std::io::Write as _;

    use super::*;

    #[test]
    fn folders_files_and_archives_open_as_libraries() {
        let root = tempfile::tempdir().unwrap();
        let library = root.path().join("Strings");

        fs::create_dir_all(library.join("Programs")).unwrap();
        fs::create_dir_all(library.join("Felt")).unwrap();
        fs::write(library.join("Programs/Violin.sfz"), "<region> sample=a.wav").unwrap();
        fs::write(library.join("Felt/multisample.xml"), "<multisample/>").unwrap();
        fs::write(library.join("Bank.sf2"), b"RIFF").unwrap();

        let opened = open(&library, &root.path().join("unused")).unwrap();

        assert_eq!(opened.name, "Strings");
        assert_eq!(opened.format, "mixed");
        assert_eq!(
            opened.instruments,
            vec![
                InstrumentFile::Multisample("Felt".into()),
                InstrumentFile::Sfz("Programs/Violin.sfz".into()),
                InstrumentFile::SoundFont("Bank.sf2".into())
            ]
        );

        let preset = open(
            &library.join("Programs/Violin.sfz"),
            &root.path().join("unused"),
        )
        .unwrap();

        assert_eq!(preset.root, library.join("Programs"));
        assert!(open(&root.path().join("x.dsproduct"), root.path()).is_err());

        let zipped = root.path().join("Piano.dslibrary");
        let mut writer = zip::ZipWriter::new(File::create(&zipped).unwrap());

        writer
            .start_file(
                "Piano/Piano.dspreset",
                zip::write::SimpleFileOptions::default(),
            )
            .unwrap();
        writer.write_all(b"<DecentSampler/>").unwrap();
        writer
            .start_file("../evil.wav", zip::write::SimpleFileOptions::default())
            .unwrap();
        writer.finish().unwrap();

        assert!(open(&zipped, &root.path().join("unpacked"))
            .unwrap_err()
            .contains("unsafe"));
    }

    #[test]
    fn include_and_module_folders_hold_no_instruments() {
        let root = tempfile::tempdir().expect("temp");
        let library = root.path().join("Orchestra");

        for file in [
            "Strings/Violins Sustain.sfz",
            "Strings/includes/violins-sustain.sfz",
            "Programs/modules/controls/env.sfz",
        ] {
            let path = library.join(file);

            fs::create_dir_all(path.parent().expect("folder")).expect("folders");
            fs::write(path, "<region> sample=a.wav").expect("sfz");
        }

        let opened = open(&library, &root.path().join("unpacked")).expect("library");

        assert_eq!(
            opened.instruments,
            [InstrumentFile::Sfz("Strings/Violins Sustain.sfz".into())]
        );
    }
}

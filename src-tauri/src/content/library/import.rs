use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

use nodaw_dsp::soundfont::SoundFontLibrary;
use sha2::{Digest, Sha256};

use super::converted::ConvertedInstrument;
use super::listing::{LibraryListing, ListedFile};
use super::measure::measure;
use super::naming::{nonce, pack_id, read_text, unique_slug};
use super::pack_writer::write_pack;
use super::sources::{self, InstrumentFile, LibrarySource};
use super::{decent, multisample, sfz_flatten, sfz_keyswitch, sfz_pitch};
use crate::content::diagnostics::PackDiagnostics;
use crate::content::manifest::{PackFile, PackManifest, LIBRARY_PATH_PREFIX, PACK_MANIFEST_FILE};

const MAX_INSTRUMENTS: usize = 256;
const MAX_WIDENING: usize = 1;
const README: &str = "LIBRARY.txt";

static CANCELLED: AtomicBool = AtomicBool::new(false);
pub const CANCELLED_MESSAGE: &str = "the import was canceled";

pub fn cancel_import() {
    CANCELLED.store(true, Ordering::Relaxed);
}

pub(super) fn cancelled() -> bool {
    CANCELLED.load(Ordering::Relaxed)
}

#[derive(Debug)]
pub struct ImportedLibrary {
    pub id: String,
    pub notes: Vec<String>,
}

// Reads nothing outside `boundary`; paths a preset file names never widen it.
pub fn import(
    content_root: &Path,
    source: &Path,
    boundary: &Path,
    progress: &(dyn Fn(usize, usize) + Sync),
) -> Result<ImportedLibrary, String> {
    CANCELLED.store(false, Ordering::Relaxed);

    let source = dunce::canonicalize(source)
        .map_err(|error| format!("cannot open `{}`: {error}", source.display()))?;
    let boundary = dunce::canonicalize(boundary)
        .map_err(|error| format!("cannot open `{}`: {error}", boundary.display()))?;

    if !source.starts_with(&boundary) {
        return Err(format!(
            "`{}` lies outside the folder it may be read from",
            source.display()
        ));
    }

    fs::create_dir_all(content_root).map_err(|error| error.to_string())?;

    let staging = content_root.join(format!(".importing-{}", nonce()));
    let result = build(content_root, &source, &boundary, &staging, progress);

    if result.is_err() {
        let _ = fs::remove_dir_all(&staging);
    }

    result
}

fn build(
    content_root: &Path,
    source: &Path,
    boundary: &Path,
    staging: &Path,
    progress: &(dyn Fn(usize, usize) + Sync),
) -> Result<ImportedLibrary, String> {
    fs::create_dir_all(staging.join("sfz")).map_err(|error| error.to_string())?;

    let mut opened = sources::open(source, &staging.join("library"))?;
    let mut notes = opened.notes.clone();
    let mut instruments = convert_all(&opened, &mut notes);

    for _ in 0..MAX_WIDENING {
        let escaped = notes
            .iter()
            .any(|note| note.contains("outside the library folder"));

        let wider = sources::widen(&opened);

        match wider {
            Some(wider) if escaped && instruments.len() < opened.instruments.len() => {
                if !wider.root.starts_with(boundary) {
                    notes.push(format!(
                        "it reads files from `{}`; add that folder to play them",
                        wider.root.display()
                    ));
                    break;
                }

                opened = wider;
                notes = opened.notes.clone();
                instruments = convert_all(&opened, &mut notes);
            }
            _ => break,
        }
    }

    if instruments.is_empty() {
        return Err(format!(
            "nothing in it could be played: {}",
            notes.join("; ")
        ));
    }

    let listing = list_files(&opened.root, &mut instruments, &mut notes)?;
    let library_path = if opened.unpacked {
        "library".to_owned()
    } else {
        opened.root.to_string_lossy().into_owned()
    };
    let source_path = source.to_string_lossy().into_owned();
    let id = pack_id(content_root, &opened.name, &source_path);
    let mut manifest = write_pack(
        staging,
        &id,
        &opened,
        (&library_path, &source_path),
        &instruments,
    )?;

    listing.write(staging)?;
    write_manifest(staging, &manifest)?;
    manifest.files = pack_files(staging)?;
    write_manifest(staging, &manifest)?;
    if cancelled() {
        return Err(CANCELLED_MESSAGE.into());
    }

    measure(content_root, staging, &mut manifest, &mut notes, progress);

    if cancelled() {
        return Err(CANCELLED_MESSAGE.into());
    }

    if manifest.instruments.is_empty() {
        return Err(format!(
            "none of its instruments loads: {}",
            notes.join("; ")
        ));
    }

    write_manifest(staging, &manifest)?;
    PackManifest::parse(&String::from_utf8_lossy(&manifest.canonical_text()?))?;
    install(content_root, staging, &id)?;
    PackDiagnostics::refresh(content_root, &content_root.join(&id), &manifest);

    Ok(ImportedLibrary { id, notes })
}

pub(super) type SoundFontRef = (String, u16, u8);
type Converted = Vec<(ConvertedInstrument, Option<SoundFontRef>)>;

pub(super) struct Prepared {
    pub(super) slug: String,
    pub(super) converted: ConvertedInstrument,
    pub(super) soundfont: Option<SoundFontRef>,
    pub(super) folder_words: Vec<String>,
}

fn convert_all(opened: &LibrarySource, notes: &mut Vec<String>) -> Vec<Prepared> {
    let mut prepared = Vec::new();
    let mut slugs = BTreeSet::new();

    for file in &opened.instruments {
        let (relative, folder_words) = match file {
            InstrumentFile::Sfz(path)
            | InstrumentFile::SoundFont(path)
            | InstrumentFile::Decent(path) => (
                path.clone(),
                path.split('/').map(str::to_owned).collect::<Vec<_>>(),
            ),
            InstrumentFile::Multisample(folder) => (
                folder.clone(),
                folder.split('/').map(str::to_owned).collect(),
            ),
        };
        let converted: Result<Converted, String> = match file {
            InstrumentFile::Sfz(path) => sfz_flatten::flatten(&opened.root, path)
                .and_then(|flat| sfz_instrument(path, flat))
                .map(|converted| vec![(converted, None)]),
            InstrumentFile::Decent(path) => read_text(&opened.root, path, decent::MAX_PRESET_BYTES)
                .and_then(|text| decent::convert(path, &text))
                .map(|converted| vec![(converted, None)]),
            InstrumentFile::Multisample(folder) => {
                let xml = if folder.is_empty() {
                    "multisample.xml".to_owned()
                } else {
                    format!("{folder}/multisample.xml")
                };
                let name = folder
                    .rsplit('/')
                    .next()
                    .filter(|name| !name.is_empty())
                    .unwrap_or(&opened.name)
                    .trim_end_matches(".multisample")
                    .to_owned();

                read_text(&opened.root, &xml, multisample::MAX_MULTISAMPLE_BYTES)
                    .and_then(|text| multisample::convert(folder, &name, &text))
                    .map(|converted| vec![(converted, None)])
            }
            InstrumentFile::SoundFont(path) => soundfont_presets(&opened.root, path),
        };

        match converted {
            Ok(list) => {
                for (converted, soundfont) in list {
                    if prepared.len() >= MAX_INSTRUMENTS {
                        notes.push(format!(
                            "only the first {MAX_INSTRUMENTS} instruments were added"
                        ));

                        return prepared;
                    }

                    notes.extend(
                        converted
                            .notes
                            .iter()
                            .map(|note| format!("{}: {note}", converted.name)),
                    );

                    let slug = unique_slug(&converted.name, &mut slugs);

                    prepared.push(Prepared {
                        slug,
                        converted,
                        soundfont,
                        folder_words: folder_words.clone(),
                    });
                }
            }
            Err(error) => notes.push(format!("{relative}: {error}")),
        }
    }

    prepared
}

fn sfz_instrument(path: &str, flat: sfz_flatten::FlatSfz) -> Result<ConvertedInstrument, String> {
    let name = path
        .rsplit('/')
        .next()
        .unwrap_or(path)
        .trim_end_matches(".sfz")
        .to_owned();
    let mut converted = ConvertedInstrument {
        name,
        sfz: flat.text,
        words: flat.labels,
        samples: flat.samples,
        notes: flat.notes,
        ..Default::default()
    };

    let (written, transpose) = sfz_pitch::written_pitch(&converted.sfz)?;

    if let Some(transpose) = transpose {
        converted.sfz = written;
        converted.notes.push(format!(
            "every region is transposed by {transpose} semitones; NoDAW plays it at written pitch (note_offset {transpose})"
        ));
    }

    if let Some(split) = sfz_keyswitch::split(&converted.sfz)? {
        converted.sfz = split.base;
        converted.layers = split.layers;
        converted.default_articulation = split.default;
        converted.notes.extend(split.notes);
    }

    Ok(converted)
}

fn soundfont_presets(root: &Path, path: &str) -> Result<Converted, String> {
    let presets = SoundFontLibrary::presets(&root.join(path))?;
    let bank_name = path
        .rsplit('/')
        .next()
        .unwrap_or(path)
        .trim_end_matches(".sf2")
        .to_owned();
    let single = presets.len() == 1;

    if presets.is_empty() {
        return Err("the SoundFont has no presets".into());
    }

    Ok(presets
        .into_iter()
        .map(|preset| {
            let name = if single || preset.name.is_empty() {
                format!("{bank_name} {}", preset.name).trim().to_owned()
            } else {
                preset.name.clone()
            };
            let mut words = vec![bank_name.clone(), preset.name.clone()];

            if preset.bank == 128 {
                words.push("kit".into());
            }

            let converted = ConvertedInstrument {
                name,
                words,
                samples: BTreeSet::from([path.to_owned()]),
                ..Default::default()
            };

            (
                converted,
                Some((
                    format!("{LIBRARY_PATH_PREFIX}{path}"),
                    preset.bank,
                    preset.program,
                )),
            )
        })
        .collect())
}

fn list_files(
    root: &Path,
    instruments: &mut Vec<Prepared>,
    notes: &mut Vec<String>,
) -> Result<LibraryListing, String> {
    let root = &resolved(root);
    let mut sizes: BTreeMap<String, Option<u64>> = BTreeMap::new();

    for sample in instruments
        .iter()
        .flat_map(|instrument| instrument.converted.samples.iter())
    {
        sizes
            .entry(sample.clone())
            .or_insert_with(|| regular_size(root, sample));
    }

    instruments.retain(|instrument| {
        let missing = instrument
            .converted
            .samples
            .iter()
            .filter(|sample| sizes.get(*sample).copied().flatten().is_none())
            .count();

        if missing > 0 {
            notes.push(format!(
                "{}: left out, {missing} of its files are missing",
                instrument.converted.name
            ));
        }

        missing == 0
    });

    let used: BTreeSet<&String> = instruments
        .iter()
        .flat_map(|instrument| instrument.converted.samples.iter())
        .collect();
    let files: Vec<ListedFile> = used
        .into_iter()
        .filter_map(|path| {
            sizes.get(path).copied().flatten().map(|bytes| ListedFile {
                path: path.clone(),
                bytes,
            })
        })
        .collect();

    if files.len() > super::listing::MAX_LISTED_FILES {
        return Err("the library reads more files than NoDAW lists for one pack".into());
    }

    Ok(LibraryListing { files })
}

// Canonicalize the root like its files: macOS /var is /private/var; std adds `\\?\` on Windows, dunce does not.
fn resolved(root: &Path) -> PathBuf {
    dunce::canonicalize(root).unwrap_or_else(|_| root.to_path_buf())
}

fn regular_size(root: &Path, relative: &str) -> Option<u64> {
    let path = dunce::canonicalize(root.join(relative)).ok()?;
    let metadata = fs::metadata(&path).ok()?;

    (path.starts_with(root) && metadata.is_file()).then_some(metadata.len())
}

fn pack_files(staging: &Path) -> Result<Vec<PackFile>, String> {
    let mut files = Vec::new();

    for folder in [staging.to_path_buf(), staging.join("sfz")] {
        let mut entries: Vec<PathBuf> = fs::read_dir(&folder)
            .map_err(|error| error.to_string())?
            .flatten()
            .map(|entry| entry.path())
            .filter(|path| path.is_file())
            .collect();

        entries.sort();

        for path in entries {
            let relative = path
                .strip_prefix(staging)
                .map_err(|error| error.to_string())?
                .to_string_lossy()
                .replace('\\', "/");

            if relative == PACK_MANIFEST_FILE
                || relative == super::listing::LISTING_FILE
                || relative.starts_with('.')
            {
                continue;
            }

            let bytes = fs::read(&path).map_err(|error| error.to_string())?;

            files.push(PackFile {
                path: relative,
                sha256: format!("{:x}", Sha256::digest(&bytes)),
                bytes: bytes.len() as u64,
                source: None,
                license: None,
                model: None,
            });
        }
    }

    Ok(files)
}

fn write_manifest(staging: &Path, manifest: &PackManifest) -> Result<(), String> {
    let readme = format!(
        "{}\n\nMade by NoDAW from your library `{}`.\nIts files stay yours: NoDAW never copies them into projects or shares them.\n",
        manifest.name,
        manifest.library.as_ref().map_or("", |library| library.path.as_str())
    );

    fs::write(staging.join(README), readme).map_err(|error| error.to_string())?;
    fs::write(staging.join(PACK_MANIFEST_FILE), manifest.canonical_text()?)
        .map_err(|error| error.to_string())
}

fn install(content_root: &Path, staging: &Path, id: &str) -> Result<(), String> {
    let destination = content_root.join(id);
    let trash = content_root.join(format!(".trash-{id}-{}", nonce()));

    if destination.exists() {
        fs::rename(&destination, &trash)
            .map_err(|error| format!("cannot replace the earlier pack: {error}"))?;
    }

    if let Err(error) = fs::rename(staging, &destination) {
        let _ = fs::rename(&trash, &destination);

        return Err(format!("cannot move the pack into place: {error}"));
    }

    let _ = fs::remove_dir_all(&trash);

    Ok(())
}

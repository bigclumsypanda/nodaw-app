use std::path::{Path, PathBuf};

use nodaw_dsp::sampler::level::{ReferenceLevel, DRUM_PITCHES, MELODIC_PITCHES, PROBE_GAIN_DB};
use nodaw_dsp::sampler::sfizz::SfizzInstrument;
use nodaw_dsp::sampler::SamplerMode;
use nodaw_plugin_ipc::vst3_state::Chunks;
use rayon::prelude::*;
use serde::Serialize;

use crate::content::library::metadata;
use crate::content::library::sfz_flatten::{flatten, FlatSfz};
use crate::content::library::sources::{self, InstrumentFile, LibrarySource};

use super::states::hash;

const STATE_VERSION: u64 = 5;
const VOLUME_DB: (f32, f32) = (-60.0, 6.0);
const VOICES: i32 = 64;
const PRELOAD_FRAMES: i32 = 8192;
const SCALA_ROOT_KEY: i32 = 60;
const TUNING_HZ: f32 = 440.0;
const SAMPLE_QUALITY: i32 = 2;
const OSCILLATOR_QUALITY: i32 = 1;
const FREEWHEELING_SAMPLE_QUALITY: i32 = 10;
const FREEWHEELING_OSCILLATOR_QUALITY: i32 = 3;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SfzKeyswitch {
    pub key: u8,
    pub title: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SfzControl {
    pub cc: u8,
    pub title: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SfizzSound {
    pub name: String,
    pub file: String,
    pub role: String,
    pub tags: Vec<String>,
    pub volume_db: f32,
    pub keyswitches: Vec<SfzKeyswitch>,
    pub default_keyswitch: Option<u8>,
    pub controls: Vec<SfzControl>,
    pub playable_range: Option<[u8; 2]>,
    pub state_sha256: String,
    #[serde(skip)]
    pub state: Vec<u8>,
}

#[derive(Debug, Serialize)]
pub struct SfizzSounds {
    pub library: String,
    pub sounds: Vec<SfizzSound>,
    pub notes: Vec<String>,
}

pub fn sounds(
    source: &Path,
    boundary: Option<&Path>,
    progress: &(dyn Fn(usize, usize) + Sync),
) -> Result<SfizzSounds, String> {
    let is_sfz = source
        .extension()
        .is_some_and(|extension| extension.eq_ignore_ascii_case("sfz"));

    if !source.is_dir() && !is_sfz {
        return Err("pick a folder of SFZ instruments or an .sfz file".into());
    }

    let library = sources::open(source, Path::new(""))?;
    let boundary = boundary
        .map(|boundary| dunce::canonicalize(boundary).unwrap_or_else(|_| boundary.to_path_buf()));
    let wider = sources::widen(&library).filter(|wider| {
        boundary
            .as_deref()
            .is_none_or(|boundary| wider.root.starts_with(boundary))
    });
    let mut notes = library.notes.clone();
    let entries: Vec<&str> = library
        .instruments
        .iter()
        .filter_map(|instrument| match instrument {
            InstrumentFile::Sfz(entry) => Some(entry.as_str()),
            _ => None,
        })
        .collect();
    let others = library.instruments.len() - entries.len();

    if others > 0 {
        notes.push(format!(
            "{others} files are no SFZ instruments; add them under Content → Your sample libraries"
        ));
    }

    if entries.is_empty() {
        return Err("the folder has no SFZ instruments".into());
    }

    let done = std::sync::atomic::AtomicUsize::new(0);
    let results: Vec<Result<SfizzSound, String>> = entries
        .par_iter()
        .map(|entry| {
            let sound = sound(&library, wider.as_ref(), entry);

            progress(
                done.fetch_add(1, std::sync::atomic::Ordering::Relaxed) + 1,
                entries.len(),
            );

            sound.map_err(|error| format!("{entry}: left out ({error})"))
        })
        .collect();
    let mut sounds = Vec::new();

    for result in results {
        match result {
            Ok(sound) => sounds.push(sound),
            Err(note) => notes.push(note),
        }
    }

    Ok(SfizzSounds {
        library: library.name,
        sounds,
        notes,
    })
}

fn sound(
    library: &LibrarySource,
    wider: Option<&LibrarySource>,
    entry: &str,
) -> Result<SfizzSound, String> {
    let (root, flat) = flat(library, wider, entry)?;
    let file = dunce::canonicalize(library.root.join(entry))
        .map_err(|error| format!("cannot read the file: {error}"))?;
    let name = Path::new(entry)
        .file_stem()
        .map(|stem| stem.to_string_lossy().into_owned())
        .unwrap_or_else(|| library.name.clone());
    let mut words = vec![name.clone(), library.name.clone()];

    words.extend(entry.split('/').map(str::to_owned));
    words.extend(flat.labels.iter().cloned());

    let role = metadata::role(&words).to_owned();
    let pitches: &[u8] = if role == "drums" {
        &DRUM_PITCHES
    } else {
        &MELODIC_PITCHES
    };
    let mut voice =
        SfizzInstrument::open_flat(&root, &flat.text, SamplerMode::Export, PROBE_GAIN_DB)?;
    let level = match ReferenceLevel::measure(&mut voice, pitches) {
        Err(_) => ReferenceLevel::measure(&mut voice, &metadata::region_keys(&flat.text)),
        measured => measured,
    };
    let volume_db = level?.gain_db().clamp(VOLUME_DB.0, VOLUME_DB.1);
    let playable_range = (role != "drums")
        .then(|| metadata::playable_range(&metadata::regions(&flat.text)))
        .flatten();
    let path = file.to_string_lossy().into_owned();
    let state = Chunks {
        component: component_chunk(&path, volume_db),
        controller: Vec::new(),
    }
    .encode();

    Ok(SfizzSound {
        name,
        file: path,
        tags: metadata::tags(&words),
        role,
        volume_db,
        keyswitches: flat
            .keyswitches
            .iter()
            .map(|(key, title)| SfzKeyswitch {
                key: *key,
                title: title.clone(),
            })
            .collect(),
        default_keyswitch: flat.default_keyswitch,
        controls: flat
            .controls
            .iter()
            .map(|(cc, title)| SfzControl {
                cc: *cc,
                title: title.clone(),
            })
            .collect(),
        playable_range,
        state_sha256: hash(&state),
        state,
    })
}

fn flat(
    library: &LibrarySource,
    wider: Option<&LibrarySource>,
    entry: &str,
) -> Result<(PathBuf, FlatSfz), String> {
    let error = match flatten(&library.root, entry) {
        Ok(flat) => return Ok((library.root.clone(), flat)),
        Err(error) => error,
    };

    let folder = library
        .root
        .file_name()
        .map(|name| name.to_string_lossy().into_owned());

    match (wider, folder) {
        (Some(wider), Some(folder)) => flatten(&wider.root, &format!("{folder}/{entry}"))
            .map(|flat| (wider.root.clone(), flat)),
        _ => Err(error),
    }
}

// Byte for byte sfizz's `SfizzVstState::store` layout (state version 5, little-endian `IBStreamer`).
pub fn component_chunk(sfz: &str, volume_db: f32) -> Vec<u8> {
    let mut bytes = Vec::with_capacity(96 + sfz.len());
    let string = |bytes: &mut Vec<u8>, text: &str| {
        bytes.extend_from_slice(&(text.len() as i32 + 1).to_le_bytes());
        bytes.extend_from_slice(text.as_bytes());
        bytes.push(0);
    };

    bytes.extend_from_slice(&STATE_VERSION.to_le_bytes());
    string(&mut bytes, sfz);
    bytes.extend_from_slice(&volume_db.to_le_bytes());

    for value in [VOICES, 0, PRELOAD_FRAMES] {
        bytes.extend_from_slice(&value.to_le_bytes());
    }

    string(&mut bytes, "");
    bytes.extend_from_slice(&SCALA_ROOT_KEY.to_le_bytes());
    bytes.extend_from_slice(&TUNING_HZ.to_le_bytes());
    bytes.extend_from_slice(&0f32.to_le_bytes());

    for value in [
        SAMPLE_QUALITY,
        OSCILLATOR_QUALITY,
        FREEWHEELING_SAMPLE_QUALITY,
        FREEWHEELING_OSCILLATOR_QUALITY,
    ] {
        bytes.extend_from_slice(&value.to_le_bytes());
    }

    bytes.extend_from_slice(&0i16.to_le_bytes());
    bytes.extend_from_slice(&(-1i32).to_le_bytes());
    bytes.extend_from_slice(&0u32.to_le_bytes());

    bytes
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;

    fn sine(path: &Path, amplitude: f32) {
        let spec = hound::WavSpec {
            channels: 1,
            sample_rate: 48_000,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        };

        std::fs::create_dir_all(path.parent().expect("folder")).expect("folder");

        let mut writer = hound::WavWriter::create(path, spec).expect("wav");

        for index in 0..48_000 {
            let phase = index as f32 * 220.0 / 48_000.0 * std::f32::consts::TAU;

            writer
                .write_sample((phase.sin() * amplitude * 32_000.0) as i16)
                .expect("sample");
        }

        writer.finalize().expect("wav");
    }

    pub fn library(root: &Path) -> PathBuf {
        let library = root.join("Growl Bass");

        sine(&library.join("Samples/finger.wav"), 0.02);
        sine(&library.join("Samples/slap.wav"), 0.02);
        std::fs::create_dir_all(library.join("Programs")).expect("folder");
        std::fs::write(
            library.join("Programs/DI Bass.sfz"),
            "<control> default_path=../Samples/ label_cc70=Muting label_cc7=Volume\n<global> sw_lokey=c#0 sw_hikey=c1 sw_default=c1\n<group> sw_last=c1 sw_label=Finger\n<region> lokey=28 hikey=60 pitch_keycenter=45 sample=finger.wav\n<group> sw_last=13 sw_label=Pizz\n<region> lokey=28 hikey=60 pitch_keycenter=45 sample=slap.wav\n",
        )
        .expect("sfz");
        std::fs::write(library.join("notes.txt"), "not an instrument").expect("text");

        library
    }

    #[test]
    fn an_sfz_instrument_becomes_a_sfizz_state_at_its_measured_level() {
        let root = tempfile::tempdir().expect("temp");
        let library = library(root.path());
        let made = sounds(&library, None, &|_, _| {}).expect("sounds");
        let sound = &made.sounds[0];

        assert_eq!(made.library, "Growl Bass");
        assert_eq!(sound.name, "DI Bass");
        assert_eq!(sound.role, "bass");
        assert_eq!(
            sound.keyswitches,
            vec![
                SfzKeyswitch {
                    key: 24,
                    title: "Finger".into()
                },
                SfzKeyswitch {
                    key: 13,
                    title: "Pizz".into()
                },
            ]
        );
        assert_eq!(sound.default_keyswitch, Some(24));
        assert_eq!(sound.playable_range, Some([28, 60]));
        assert_eq!(
            sound.controls,
            vec![
                SfzControl {
                    cc: 70,
                    title: "Muting".into()
                },
                SfzControl {
                    cc: 7,
                    title: "Volume".into()
                },
            ]
        );
        assert_eq!(
            sound.volume_db, VOLUME_DB.1,
            "a quiet library is raised as far as sfizz allows"
        );

        let chunks = Chunks::decode(&sound.state).expect("NDV3");
        let component = chunks.component;
        let path = sound.file.as_bytes();

        assert!(chunks.controller.is_empty());
        assert_eq!(component[..8], STATE_VERSION.to_le_bytes());
        assert_eq!(component[8..12], (path.len() as i32 + 1).to_le_bytes());
        assert_eq!(&component[12..12 + path.len()], path);
        assert_eq!(
            component.len(),
            12 + path.len() + 1 + 4 + 12 + 5 + 12 + 16 + 2 + 4 + 4
        );
        assert_eq!(sound.state_sha256, hash(&sound.state));

        let single =
            sounds(&library.join("Programs/DI Bass.sfz"), None, &|_, _| {}).expect("one file");

        assert_eq!(single.sounds[0].state_sha256, sound.state_sha256);
        assert!(sounds(&library.join("notes.txt"), None, &|_, _| {}).is_err());
    }

    #[test]
    fn a_folder_of_programs_reads_its_samples_beside_it_inside_the_boundary() {
        let root = tempfile::tempdir().expect("temp");
        let library = library(root.path());

        std::fs::write(
            library.join("Programs/Slap Bass.sfz"),
            "<region> lokey=28 hikey=60 pitch_keycenter=45 sample=../Samples/slap.wav
",
        )
        .expect("sfz");

        let programs = library.join("Programs");
        let made = sounds(&programs, Some(&library), &|_, _| {}).expect("sounds");
        let names: Vec<&str> = made
            .sounds
            .iter()
            .map(|sound| sound.name.as_str())
            .collect();

        assert_eq!(names, ["DI Bass", "Slap Bass"]);

        let refused = sounds(&programs, Some(&programs), &|_, _| {}).expect("notes");

        assert!(refused.sounds.is_empty());
        assert!(refused.notes.iter().all(|note| note.contains("left out")));
    }
}

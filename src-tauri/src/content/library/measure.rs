use std::collections::BTreeMap;
use std::path::Path;

use nodaw_dsp::sampler::level::{ReferenceLevel, DRUM_PITCHES, MELODIC_PITCHES, PROBE_GAIN_DB};
use nodaw_dsp::sampler::sfizz::SfizzInstrument;
use nodaw_dsp::sampler::SamplerMode;
use nodaw_dsp::soundfont::{soundfont_plan, SoundFontFactory};
use nodaw_dsp::traits::{Instrument, InstrumentFactory};
use rayon::prelude::*;

use crate::content::manifest::{PackInstrument, PackManifest};

type Measured = Result<(f32, BTreeMap<String, f32>), String>;

pub(super) fn measure(
    content_root: &Path,
    staging: &Path,
    manifest: &mut PackManifest,
    notes: &mut Vec<String>,
    progress: &(dyn Fn(usize, usize) + Sync),
) {
    let pack = staging
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default();
    let total = manifest.instruments.len();
    let done = std::sync::atomic::AtomicUsize::new(0);
    let results: Vec<Measured> = manifest
        .instruments
        .par_iter()
        .map(|instrument| {
            if super::import::cancelled() {
                return Err(super::import::CANCELLED_MESSAGE.to_owned());
            }

            let drums = instrument.roles.iter().any(|role| role == "drums");
            let level = |path: &str| -> Result<f32, String> {
                let mut voice = open_voice(content_root, &pack, instrument, path)?;
                let pitches: &[u8] = if drums {
                    &DRUM_PITCHES
                } else {
                    &MELODIC_PITCHES
                };
                let measured = match ReferenceLevel::measure(voice.as_mut(), pitches) {
                    Err(_) => ReferenceLevel::measure(
                        voice.as_mut(),
                        &sfz_region_keys(&content_root.join(&pack).join(path)),
                    ),
                    measured => measured,
                };

                Ok(measured?.gain_db())
            };
            let main = level(&instrument.path);
            let mut layers = BTreeMap::new();

            for (name, entry) in instrument.articulations.iter().flatten() {
                if let Some(path) = &entry.path {
                    layers.insert(name.clone(), level(path).unwrap_or(0.0));
                }
            }

            progress(
                done.fetch_add(1, std::sync::atomic::Ordering::Relaxed) + 1,
                total,
            );

            main.map(|gain| (gain, layers))
        })
        .collect();
    let mut kept = Vec::new();

    for (mut instrument, result) in std::mem::take(&mut manifest.instruments)
        .into_iter()
        .zip(results)
    {
        match result {
            Ok((gain, layers)) => {
                instrument.gain_db = gain;

                for (name, entry) in instrument.articulations.iter_mut().flatten() {
                    entry.gain_db = layers.get(name).copied();
                }

                kept.push(instrument);
            }
            Err(error) => notes.push(format!(
                "{}: left out, it does not load ({error})",
                instrument.name
            )),
        }
    }

    manifest.instruments = kept;
}

fn sfz_region_keys(path: &Path) -> Vec<u8> {
    std::fs::read_to_string(path)
        .map(|text| super::metadata::region_keys(&text))
        .unwrap_or_default()
}

fn open_voice(
    content_root: &Path,
    pack: &str,
    instrument: &PackInstrument,
    path: &str,
) -> Result<Box<dyn Instrument>, String> {
    if let (Some(bank), Some(program)) = (instrument.bank, instrument.program) {
        return SoundFontFactory::new(Some(content_root.to_path_buf())).create(
            &soundfont_plan(format!("{pack}/{path}"), bank, program, PROBE_GAIN_DB),
            48_000.0,
        );
    }

    Ok(Box::new(SfizzInstrument::load_with_mode(
        &content_root.join(pack).join(path),
        content_root,
        48_000.0,
        SamplerMode::Export,
        PROBE_GAIN_DB,
    )?))
}

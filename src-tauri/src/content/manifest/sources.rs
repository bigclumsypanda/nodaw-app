use std::collections::BTreeSet;

use super::playing::validate_playing;
use super::{
    license_allowed, DrumMapEntry, PackFile, PackInstrument, ALLOWED_TIERS, MAX_DRUM_LANES,
    MAX_SOUNDFONT_BANK,
};

const MAX_SOURCE_BYTES: usize = 512;

pub(super) fn validate_instrument_source(
    instrument: &PackInstrument,
    file_paths: &BTreeSet<&str>,
) -> Result<(), String> {
    let id = &instrument.id;

    match (
        instrument.path.ends_with(".sf2"),
        instrument.bank,
        instrument.program,
    ) {
        (false, None, None) if instrument.path.ends_with(".sfz") => {}
        (true, Some(bank), Some(program)) => {
            if bank > MAX_SOUNDFONT_BANK || program > 127 {
                return Err(format!(
                    "instrument `{id}` must select bank 0..{MAX_SOUNDFONT_BANK} and program 0..127"
                ));
            }
        }
        (true, _, _) => {
            return Err(format!(
                "instrument `{id}` must name its SoundFont bank and program"
            ));
        }
        _ => {
            return Err(format!(
                "instrument `{id}` must point at an .sfz file, or at an .sf2 bank with a bank and program"
            ));
        }
    }

    if let Some(tier) = &instrument.tier {
        if !ALLOWED_TIERS.contains(&tier.as_str()) {
            return Err(format!("instrument `{id}` has unknown tier `{tier}`"));
        }
    }

    validate_playing(instrument)?;
    validate_one_shot(instrument, file_paths)?;

    instrument
        .drum_map
        .as_ref()
        .map_or(Ok(()), |map| validate_drum_map(id, map))
}

fn validate_one_shot(
    instrument: &PackInstrument,
    file_paths: &BTreeSet<&str>,
) -> Result<(), String> {
    let id = &instrument.id;

    if instrument.portable && !instrument.path.ends_with(".sfz") {
        return Err(format!("instrument `{id}` can only be portable as an SFZ"));
    }

    if let Some(kit) = &instrument.fill_kit {
        let word = kit.strip_prefix("drum/").unwrap_or("");
        let valid = !word.is_empty()
            && word.len() <= 48
            && word
                .bytes()
                .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-');

        if !valid || instrument.drum_map.is_none() {
            return Err(format!(
                "instrument `{id}` fillKit must name a `drum/…` kit next to a drum map"
            ));
        }
    }

    if let Some(sample) = &instrument.sample {
        if !instrument.portable
            || !sample.ends_with(".wav")
            || !file_paths.contains(sample.as_str())
        {
            return Err(format!(
                "instrument `{id}` sample must be a listed WAV of a portable instrument"
            ));
        }
    }

    if let Some(category) = &instrument.category {
        let word = (2..=24).contains(&category.len())
            && category.bytes().all(|byte| byte.is_ascii_lowercase());

        if instrument.sample.is_none() || !word {
            return Err(format!(
                "instrument `{id}` category must be a lowercase word next to its sample"
            ));
        }
    }

    Ok(())
}

pub(super) fn validate_file_origin(file: &PackFile, pack: &str) -> Result<(), String> {
    if let Some(source) = &file.source {
        let web = source.starts_with("https://") || source.starts_with("http://");

        if !web || source.len() > MAX_SOURCE_BYTES || source.chars().any(char::is_control) {
            return Err(format!("file `{}` source must be a web address", file.path));
        }
    }

    if let Some(license) = &file.license {
        if !license_allowed(license, pack) {
            return Err(format!(
                "file `{}` license `{license}` is not on the content policy allowlist",
                file.path
            ));
        }
    }

    Ok(())
}

pub(super) fn validate_drum_map(
    id: &str,
    map: &std::collections::BTreeMap<String, DrumMapEntry>,
) -> Result<(), String> {
    if map.is_empty() || map.len() > MAX_DRUM_LANES {
        return Err(format!(
            "instrument `{id}` drumMap must list 1..{MAX_DRUM_LANES} lanes"
        ));
    }

    for (lane, entry) in map {
        let valid_lane = !lane.is_empty()
            && lane.len() <= 12
            && lane
                .bytes()
                .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b':');

        if !valid_lane {
            return Err(format!(
                "instrument `{id}` has an invalid drum lane `{lane}`"
            ));
        }

        if entry.notes.is_empty()
            || entry.notes.len() > 8
            || entry.notes.iter().any(|note| *note > 127)
        {
            return Err(format!(
                "instrument `{id}` drum lane `{lane}` needs 1..8 MIDI notes"
            ));
        }

        for (controller, value) in entry.cc.iter().flatten() {
            let number = controller
                .parse::<u8>()
                .ok()
                .filter(|number| *number <= 127);

            if number.is_none() || *value > 127 || entry.cc.as_ref().is_some_and(|cc| cc.len() > 4)
            {
                return Err(format!(
                    "instrument `{id}` drum lane `{lane}` has an invalid controller `{controller}`"
                ));
            }
        }
    }

    Ok(())
}

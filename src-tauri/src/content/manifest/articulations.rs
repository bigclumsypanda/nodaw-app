use serde::{Deserialize, Serialize};

use super::{validate_relative_path, PackInstrument};

const MAX_ARTICULATIONS: usize = 16;
const ARTICULATION_NAMES: [&str; 37] = [
    "staccato",
    "tenuto",
    "legato",
    "accent",
    "marcato",
    "mute",
    "ghost",
    "sustain",
    "vibrato",
    "expressive",
    "pizzicato",
    "spiccato",
    "tremolo",
    "harmonic",
    "palm-mute",
    "dead-note",
    "slide",
    "hammer-on",
    "arco",
    "con-sordino",
    "harmon-mute",
    "straight-mute",
    "staccatissimo",
    "growl",
    "subtone",
    "col-legno",
    "sul-ponticello",
    "sul-tasto",
    "flautando",
    "trill",
    "flutter",
    "bartok-pizzicato",
    "portato",
    "sforzando",
    "fall",
    "rip",
    "reverse",
];
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ArticulationEntry {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub keyswitch: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cc: Option<ArticulationCc>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub gain_db: Option<f32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ArticulationCc {
    pub controller: u8,
    pub value: u8,
}

pub(super) fn validate_articulations(
    instrument: &PackInstrument,
    file_paths: &std::collections::BTreeSet<&str>,
) -> Result<(), String> {
    let id = &instrument.id;

    for (field, controller) in [
        ("dynamicsCc", instrument.dynamics_cc),
        ("vibratoCc", instrument.vibrato_cc),
    ] {
        if controller.is_some_and(|controller| controller > 127) {
            return Err(format!("instrument `{id}` {field} must be 0..127"));
        }
    }

    let Some(articulations) = &instrument.articulations else {
        return match instrument.default_articulation {
            Some(_) => Err(format!(
                "instrument `{id}` names a defaultArticulation but declares no articulations"
            )),
            None => Ok(()),
        };
    };

    if !instrument.path.ends_with(".sfz") {
        return Err(format!(
            "instrument `{id}` declares articulations but is no SFZ instrument"
        ));
    }

    if articulations.is_empty() || articulations.len() > MAX_ARTICULATIONS {
        return Err(format!(
            "instrument `{id}` articulations must list 1..{MAX_ARTICULATIONS} entries"
        ));
    }

    for (name, entry) in articulations {
        if !ARTICULATION_NAMES.contains(&name.as_str()) {
            return Err(format!(
                "instrument `{id}` has unknown articulation `{name}`"
            ));
        }

        validate_articulation_entry(id, name, entry, file_paths)?;
    }

    let default = instrument
        .default_articulation
        .as_deref()
        .unwrap_or_default();

    if !articulations.contains_key(default) {
        return Err(format!(
            "instrument `{id}` defaultArticulation must name one of its articulations"
        ));
    }

    Ok(())
}

fn validate_articulation_entry(
    id: &str,
    name: &str,
    entry: &ArticulationEntry,
    file_paths: &std::collections::BTreeSet<&str>,
) -> Result<(), String> {
    let forms = [
        entry.keyswitch.is_some(),
        entry.cc.is_some(),
        entry.path.is_some(),
    ];

    if !forms.iter().any(|form| *form) {
        return Err(format!(
            "instrument `{id}` articulation `{name}` needs a keyswitch, cc or path"
        ));
    }

    if entry.keyswitch.is_some_and(|note| note > 127) {
        return Err(format!(
            "instrument `{id}` articulation `{name}` keyswitch must be 0..127"
        ));
    }

    if let Some(cc) = &entry.cc {
        if cc.controller > 127 || cc.value > 127 {
            return Err(format!(
                "instrument `{id}` articulation `{name}` controller and value must be 0..127"
            ));
        }
    }

    if let Some(gain_db) = entry.gain_db {
        if entry.path.is_none() || !gain_db.is_finite() || !(-24.0..=36.0).contains(&gain_db) {
            return Err(format!(
                "instrument `{id}` articulation `{name}` gainDb belongs to an SFZ layer and must be within -24..36"
            ));
        }
    }

    let Some(path) = &entry.path else {
        return Ok(());
    };

    validate_relative_path(path)?;

    if !path.ends_with(".sfz") || !file_paths.contains(path.as_str()) {
        return Err(format!(
            "instrument `{id}` articulation `{name}` must point at an .sfz file in the file list"
        ));
    }

    Ok(())
}

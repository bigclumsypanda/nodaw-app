use std::collections::{BTreeMap, HashSet};

use serde::Deserialize;

use crate::format::container::{read_asset, AssetDescriptor, PLUGINS_PREFIX};
use crate::format::error::OpenError;

use super::manifest::{is_clap_id, is_optional_text};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PluginSoundFile {
    plugin_id: String,
    plugin_version: String,
    origin: Option<PresetOrigin>,
    params: BTreeMap<String, f64>,
    state_sha256: Option<String>,
    #[serde(default)]
    description: String,
    #[serde(default)]
    articulations: Option<ArticulationMap>,
    #[serde(default)]
    playable_range: Option<[u8; 2]>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ArticulationMap {
    articulations: BTreeMap<String, Articulation>,
    default_name: Option<String>,
    source: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Articulation {
    title: String,
    outputs: Vec<ArticulationOutput>,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", deny_unknown_fields)]
enum ArticulationOutput {
    Note {
        key: u8,
        velocity: u8,
        channel: u8,
        #[allow(dead_code)]
        hold: bool,
    },
    Cc {
        controller: u8,
        value: u8,
        channel: u8,
    },
    Program {
        program: u8,
        channel: u8,
    },
    Route {
        channel: u8,
    },
}

impl ArticulationMap {
    fn valid(&self) -> bool {
        let byte = |value: u8| value <= 127;
        let output_ok = |output: &ArticulationOutput| match *output {
            ArticulationOutput::Note {
                key,
                velocity,
                channel,
                ..
            } => byte(key) && byte(velocity) && channel <= 15,
            ArticulationOutput::Cc {
                controller,
                value,
                channel,
            } => byte(controller) && byte(value) && channel <= 15,
            ArticulationOutput::Program { program, channel } => byte(program) && channel <= 15,
            ArticulationOutput::Route { channel } => channel <= 15,
        };

        self.articulations.len() <= 64
            && ["vst3", "reabank", "sfz", "manual"].contains(&self.source.as_str())
            && self
                .default_name
                .as_ref()
                .is_none_or(|name| self.articulations.contains_key(name))
            && self.articulations.iter().all(|(name, articulation)| {
                name.len() <= 32
                    && name.chars().all(|c| c.is_ascii_lowercase() || c == '-')
                    && articulation.title.chars().count() <= 64
                    && !articulation.title.chars().any(char::is_control)
                    && articulation.outputs.len() <= 16
                    && articulation.outputs.iter().all(output_ok)
            })
    }
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct PresetOrigin {
    file: Option<String>,
    key: Option<String>,
}

pub fn validate(
    bytes: &[u8],
    sounds: &[AssetDescriptor],
    states: &[AssetDescriptor],
) -> Result<(), OpenError> {
    let mut referenced = HashSet::new();

    for sound in sounds {
        let entry = format!("{PLUGINS_PREFIX}{}", sound.name);
        let file: PluginSoundFile = serde_json::from_slice(&read_asset(bytes, &entry)?)
            .map_err(|error| OpenError::schema_issue("plugins", format!("{entry}: {error}")))?;

        check(&entry, &file)?;

        if let Some(state) = file.state_sha256 {
            referenced.insert(format!("{state}.state"));
        }
    }

    let present: HashSet<&str> = states.iter().map(|state| state.name.as_str()).collect();

    if let Some(missing) = referenced
        .iter()
        .find(|state| !present.contains(state.as_str()))
    {
        return Err(OpenError::schema_issue(
            "plugins",
            format!("plugin state '{missing}' is missing from the container"),
        ));
    }

    if let Some(stray) = states
        .iter()
        .find(|state| !referenced.contains(&state.name))
    {
        return Err(OpenError::schema_issue(
            "plugins",
            format!(
                "plugin state '{}' is not used by any plugin sound",
                stray.name
            ),
        ));
    }

    Ok(())
}

fn check(entry: &str, file: &PluginSoundFile) -> Result<(), OpenError> {
    let text = |value: &str, limit: usize| {
        !value.is_empty() && value.len() <= limit && !value.chars().any(char::is_control)
    };
    let origin_ok = file.origin.as_ref().is_none_or(|origin| {
        (origin.file.is_some() || origin.key.is_some())
            && origin.file.as_deref().is_none_or(|path| text(path, 1024))
            && origin
                .key
                .as_deref()
                .is_none_or(|key| is_optional_text(key, 1024))
    });
    let params_ok = file.params.len() <= 1024
        && file
            .params
            .iter()
            .all(|(id, value)| id.len() <= 10 && id.parse::<u32>().is_ok() && value.is_finite());
    let state_ok = file.state_sha256.as_deref().is_none_or(|state| {
        state.len() == 64
            && state
                .chars()
                .all(|c| c.is_ascii_digit() || ('a'..='f').contains(&c))
    });

    let description_ok =
        file.description.chars().count() <= 500 && !file.description.chars().any(char::is_control);
    let articulations_ok = file
        .articulations
        .as_ref()
        .is_none_or(ArticulationMap::valid);
    let range_ok = file
        .playable_range
        .is_none_or(|[low, high]| low < high && high <= 127);

    if is_clap_id(&file.plugin_id)
        && is_optional_text(&file.plugin_version, 128)
        && description_ok
        && articulations_ok
        && range_ok
        && origin_ok
        && params_ok
        && state_ok
    {
        return Ok(());
    }

    Err(OpenError::schema_issue(
        "plugins",
        format!("plugin sound '{entry}' has an invalid field"),
    ))
}

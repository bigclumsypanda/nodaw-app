use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::traits::{Effect, Instrument, SplitEvent};

pub const CLAP: &str = "clap";
pub const CLAP_FX: &str = "clapFx";

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct ClapPluginParams {
    pub plugin_id: String,
    pub version: String,
    pub file: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub state_ref: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub preset: Option<ClapPresetRef>,
    #[serde(default)]
    pub params: BTreeMap<String, f64>,
    #[serde(default)]
    pub gain_db: f32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub node: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(optional, as = "Option<Vec<u8>>")]
    pub note_channels: Vec<u8>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    #[ts(optional, as = "Option<bool>")]
    pub latching: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct ClapPresetRef {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub file: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub key: Option<String>,
}

impl ClapPluginParams {
    pub fn parse(value: &serde_json::Value) -> Result<Self, String> {
        let params: Self = serde_json::from_value(value.clone())
            .map_err(|error| format!("clap params: {error}"))?;

        params.validate()?;

        Ok(params)
    }

    pub fn validate(&self) -> Result<(), String> {
        if self.plugin_id.is_empty() || self.file.is_empty() {
            return Err("clap params need a pluginId and a file".into());
        }

        let sha256 = |text: &str| {
            text.len() == 64
                && text
                    .chars()
                    .all(|c| c.is_ascii_digit() || ('a'..='f').contains(&c))
        };

        if self
            .state_ref
            .as_deref()
            .is_some_and(|state| !sha256(state))
        {
            return Err("clap stateRef must be a SHA-256 in lowercase hex".into());
        }

        if !self.gain_db.is_finite() || !(-60.0..=24.0).contains(&self.gain_db) {
            return Err("clap gainDb must be within -60..24".into());
        }

        for (id, value) in &self.params {
            if id.parse::<u32>().is_err() || !value.is_finite() {
                return Err(format!(
                    "clap param {id} must be a numeric id with a finite value"
                ));
            }
        }

        if self.note_channels.len() > usize::from(crate::plan::validate::MAX_CUSTOM_ARTICULATIONS)
            || self.note_channels.iter().any(|channel| *channel > 15)
        {
            return Err("clap noteChannels holds a channel 0..15 per articulation layer".into());
        }

        Ok(())
    }

    pub fn preset_to_load(&self) -> Option<&ClapPresetRef> {
        self.preset.as_ref().filter(|_| self.state_ref.is_none())
    }

    pub fn param_values(&self) -> Vec<(u32, f64)> {
        self.params
            .iter()
            .filter_map(|(id, value)| Some((id.parse().ok()?, *value)))
            .collect()
    }
}

#[derive(Default)]
pub struct UnavailableInstrument {
    failure: Option<String>,
}

impl UnavailableInstrument {
    pub fn failed(reason: String) -> Self {
        Self {
            failure: Some(reason),
        }
    }
}

impl Instrument for UnavailableInstrument {
    fn render(&mut self, _events: &[SplitEvent], out: &mut [f32], _sample_rate: f32) {
        out.fill(0.0);
    }

    fn reset(&mut self) {}

    fn substitutes_for(&self) -> Option<&'static str> {
        Some(CLAP)
    }

    fn failure(&self) -> Option<&str> {
        self.failure.as_deref()
    }
}

#[derive(Default)]
pub struct UnavailableEffect {
    failure: Option<String>,
}

impl UnavailableEffect {
    pub fn failed(reason: String) -> Self {
        Self {
            failure: Some(reason),
        }
    }
}

impl Effect for UnavailableEffect {
    fn render(&mut self, input: &[f32], output: &mut [f32], frames: usize, _sample_rate: f32) {
        output[..frames * 2].copy_from_slice(&input[..frames * 2]);
    }

    fn reset(&mut self) {}

    fn substitutes_for(&self) -> Option<&'static str> {
        Some(CLAP_FX)
    }

    fn failure(&self) -> Option<&str> {
        self.failure.as_deref()
    }
}

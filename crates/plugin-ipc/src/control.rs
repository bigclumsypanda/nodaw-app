use std::io::{self, BufRead};

use serde::{Deserialize, Serialize};

pub const MAX_MESSAGE: usize = 64 << 20;

pub const NOTICE_QUEUE: usize = 1_024;

pub const STATE_FILE_LIMIT: u64 = 4 << 20;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum StateFileFormat {
    Raw,
    JuceXml,
    JuceValueTree,
    FxpChunk,
}

impl StateFileFormat {
    const ALL: [Self; 4] = [
        Self::Raw,
        Self::JuceXml,
        Self::JuceValueTree,
        Self::FxpChunk,
    ];

    pub const fn key(self) -> &'static str {
        match self {
            Self::Raw => "state-file",
            Self::JuceXml => "state-file:juce-xml",
            Self::JuceValueTree => "state-file:juce-value-tree",
            Self::FxpChunk => "state-file:fxp-chunk",
        }
    }

    pub fn from_key(key: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|format| format.key() == key)
    }
}

pub fn read_line_bounded<R: BufRead>(reader: &mut R) -> Option<io::Result<String>> {
    let mut bytes = Vec::new();

    match io::Read::take(reader, MAX_MESSAGE as u64 + 1).read_until(b'\n', &mut bytes) {
        Ok(0) => None,
        Ok(_) if bytes.len() > MAX_MESSAGE => Some(Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "control line too long",
        ))),
        Ok(_) => {
            if bytes.last() == Some(&b'\n') {
                bytes.pop();
            }

            Some(
                String::from_utf8(bytes)
                    .map_err(|error| io::Error::new(io::ErrorKind::InvalidData, error)),
            )
        }
        Err(error) => Some(Err(error)),
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(
    tag = "command",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Command {
    Load {
        path: String,
        plugin_id: String,
        sample_rate: f64,
        max_block: u32,
        ring: String,
    },
    Activate,
    Deactivate,
    SetOffline {
        offline: bool,
    },
    SetState {
        state: String,
    },
    GetState,
    LoadPreset {
        file: Option<String>,
        key: Option<String>,
    },
    SetParam {
        id: u32,
        value: f64,
    },
    GetParams,
    ParamFromText {
        id: u32,
        text: String,
    },
    ParamToText {
        id: u32,
        value: f64,
    },
    GetInfo,
    DescribeParams,
    Reset,
    OpenGui {
        title: String,
    },
    CloseGui,
    GetKeyswitches,
    Shutdown,
}

impl Command {
    pub fn name(&self) -> &'static str {
        match self {
            Command::Load { .. } => "load",
            Command::Activate => "activate",
            Command::Deactivate => "deactivate",
            Command::SetOffline { .. } => "setOffline",
            Command::SetState { .. } => "setState",
            Command::GetState => "getState",
            Command::LoadPreset { .. } => "loadPreset",
            Command::SetParam { .. } => "setParam",
            Command::GetParams => "getParams",
            Command::ParamFromText { .. } => "paramFromText",
            Command::ParamToText { .. } => "paramToText",
            Command::GetInfo => "getInfo",
            Command::DescribeParams => "describeParams",
            Command::Reset => "reset",
            Command::OpenGui { .. } => "openGui",
            Command::CloseGui => "closeGui",
            Command::GetKeyswitches => "getKeyswitches",
            Command::Shutdown => "shutdown",
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(
    tag = "reply",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Reply {
    Ok,
    Gui {
        floating: bool,
    },
    Error {
        message: String,
    },
    Loaded {
        latency: u32,
        tail: Option<u32>,
        params: Vec<ParamInfo>,
        name: String,
        vendor: String,
    },
    State {
        state: Option<String>,
    },
    Params {
        params: Vec<ParamValue>,
    },
    Described {
        params: Vec<ParamInfo>,
        #[serde(default)]
        pages: Vec<ParamPage>,
    },
    ParamValue {
        value: Option<f64>,
    },
    ParamText {
        text: Option<String>,
    },
    Info {
        latency: u32,
        tail: Option<u32>,
    },
    Keyswitches {
        keyswitches: Vec<KeyswitchInfo>,
    },
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(
    tag = "notice",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Notice {
    ParamChanged {
        id: u32,
        value: f64,
    },
    StateDirty,
    LatencyChanged {
        frames: u32,
    },
    Tail {
        frames: u32,
    },
    Log {
        severity: String,
        message: String,
    },
    Restarted {
        latency: u32,
    },
    ParamsRescanned {
        params: Vec<ParamInfo>,
        values: Vec<ParamValue>,
    },
    ParamCleared {
        id: u32,
    },
    GuiClosed,
    Loading {
        loading: bool,
    },
    AudioThread {
        tid: i32,
    },
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Outgoing {
    Reply(Reply),
    Notice(Notice),
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParamInfo {
    pub id: u32,
    pub name: String,
    pub module: String,
    pub min: f64,
    pub max: f64,
    pub default: f64,
    pub stepped: bool,
    pub enumerated: bool,
    pub hidden: bool,
    pub automatable: bool,
    pub text: Vec<String>,
    #[serde(default)]
    pub value: f64,
    #[serde(default)]
    pub value_text: Option<String>,
    #[serde(default)]
    pub bypass: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParamPage {
    pub section: String,
    pub name: String,
    pub params: Vec<u32>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyswitchInfo {
    pub title: String,
    pub short_title: String,
    pub key: u8,
    pub kind: KeyswitchKind,
    pub min: u8,
    pub max: u8,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum KeyswitchKind {
    NoteOn,
    OnTheFly,
    OnRelease,
    KeyRange,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParamValue {
    pub id: u32,
    pub value: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanReport {
    pub path: String,
    pub plugins: Vec<PluginInfo>,
    pub presets: Vec<PresetInfo>,
    #[serde(default)]
    pub error: Option<String>,
    #[serde(default)]
    pub bridge: Option<String>,
    #[serde(default)]
    pub preset_folders: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginInfo {
    pub id: String,
    #[serde(default)]
    pub format: PluginFormat,
    pub name: String,
    pub vendor: String,
    pub version: String,
    pub features: Vec<String>,
    pub kind: PluginKind,
    pub audio_inputs: Vec<PortInfo>,
    pub audio_outputs: Vec<PortInfo>,
    pub note_inputs: Vec<NotePortInfo>,
    pub params: Vec<ParamInfo>,
    pub error: Option<String>,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PluginFormat {
    #[default]
    Clap,
    Vst3,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PluginKind {
    Instrument,
    Effect,
    NoteEffect,
    Other,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PortInfo {
    pub name: String,
    pub channels: u32,
    pub main: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NotePortInfo {
    pub name: String,
    pub dialects: Vec<NoteDialect>,
    pub preferred: Option<NoteDialect>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum NoteDialect {
    Clap,
    Midi,
    MidiMpe,
    Midi2,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PresetInfo {
    pub name: String,
    pub file: Option<String>,
    pub key: Option<String>,
    pub plugin_ids: Vec<String>,
    #[serde(default)]
    pub features: Vec<String>,
    #[serde(default)]
    pub creators: Vec<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub file_stamp: Option<String>,
}

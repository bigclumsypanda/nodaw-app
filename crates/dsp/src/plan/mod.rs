use serde::{Deserialize, Serialize};
use ts_rs::TS;

pub mod diff;
pub mod validate;

pub use diff::{
    AutomationLane, AutomationParam, AutomationPoint, AutomationShape, AutomationTarget,
    InsertParamsUpdate, InsertScope, LaneScope, PlanDiff,
};
pub use validate::{validate_plan, PlanError};

pub const PLAN_VERSION: u32 = 1;

pub const INTERNAL_SAMPLE_RATE: u32 = 48_000;

pub const MAX_DURATION_FRAMES: u64 = 3_600 * INTERNAL_SAMPLE_RATE as u64;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct RenderPlan {
    pub version: u32,
    pub engine: String,
    pub gen: u32,
    pub sample_rate: u32,
    pub duration_frames: u64,
    pub tempo_map: TempoMap,
    pub tracks: Vec<TrackPlan>,
    pub buses: Vec<BusPlan>,
    pub master: MasterPlan,
    pub events: Vec<PlanEvent>,
    pub automation: Vec<AutomationLane>,
    pub dependencies: Vec<DependencyRef>,
    pub hash: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct TempoMap {
    pub bpm: f64,
    pub changes: Vec<TempoChange>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub meters: Option<Vec<MeterChange>>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct MeterChange {
    pub frame: u64,
    pub numerator: u32,
    pub denominator: u32,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct TempoChange {
    pub frame: u64,
    pub bpm: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct TrackPlan {
    pub id: String,
    pub instrument: InstrumentPlan,
    pub gain_db: f32,
    pub pan: f32,
    pub mute: bool,
    pub solo: bool,
    pub bus: String,
    pub sends: Vec<SendPlan>,
    pub inserts: Vec<InsertPlan>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct InstrumentPlan {
    pub kind: String,
    pub gain_db: f32,
    #[ts(type = "unknown")]
    pub params: serde_json::Value,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct InsertPlan {
    pub kind: String,
    #[ts(type = "unknown")]
    pub params: serde_json::Value,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct SendPlan {
    pub bus: String,
    pub gain_db: f32,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct BusPlan {
    pub id: String,
    pub gain_db: f32,
    pub pan: f32,
    pub mute: bool,
    pub output: String,
    pub inserts: Vec<InsertPlan>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct MasterPlan {
    pub gain_db: f32,
    pub inserts: Vec<InsertPlan>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct PlanEvent {
    pub frame: u64,
    pub kind: PlanEventKind,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub enum PlanEventKind {
    NoteOn {
        track: String,
        id: u64,
        pitch: u8,
        velocity: u8,
        articulation: Option<Articulation>,
        glide: bool,
    },
    NoteOff {
        track: String,
        id: u64,
        pitch: u8,
    },
    Control {
        track: String,
        controller: u8,
        value: u8,
    },
    PitchBend {
        track: String,
        semitones: f32,
    },
    Midi {
        track: String,
        status: u8,
        data1: u8,
        data2: u8,
    },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub enum Articulation {
    Normal,
    Staccato,
    Tenuto,
    Legato,
    Accent,
    Marcato,
    Mute,
    Ghost,
    Custom(u8),
    #[serde(rename_all = "camelCase")]
    Reversed {
        layer: u8,
        align_frames: u32,
    },
}

impl Articulation {
    pub fn is_legato(self) -> bool {
        self == Articulation::Legato
    }
}

impl PlanEventKind {
    pub fn track(&self) -> &str {
        match self {
            PlanEventKind::NoteOn { track, .. }
            | PlanEventKind::NoteOff { track, .. }
            | PlanEventKind::Control { track, .. }
            | PlanEventKind::PitchBend { track, .. }
            | PlanEventKind::Midi { track, .. } => track,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct DependencyRef {
    pub id: String,
    pub version: String,
    pub hash: Option<String>,
}

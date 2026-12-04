use serde::{Deserialize, Serialize};
use ts_rs::TS;

// Bump whenever a model or post-processing step changes; cached analyses of another version are redone.
pub const PIPELINE_VERSION: u32 = 3;

pub const CLEAN_VOCALS_VERSION: u32 = 1;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct SongAnalysis {
    pub version: u32,
    pub sha256: String,
    pub duration_seconds: f64,
    pub sample_rate: u32,
    pub models: Vec<AnalysisModel>,
    pub grid: BeatGrid,
    pub key: KeyEstimate,
    pub chords: Vec<ChordSpan>,
    pub notes: StemNotes,
    pub drums: Vec<DrumHit>,
    pub vocal_activity: Vec<TimeSpan>,
    pub vocal_contour: Vec<VocalBeat>,
    pub lyrics: Lyrics,
    pub bars: Vec<BarFeatures>,
    pub stems: StemFiles,
    pub vocal_separation: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct AnalysisModel {
    pub id: String,
    pub version: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct BeatGrid {
    pub beats: Vec<f64>,
    pub downbeats: Vec<f64>,
    pub beats_per_bar: u32,
    pub beat_unit: u32,
    pub tempo: f64,
    pub tempo_curve: Vec<f64>,
    pub tempo_stable: bool,
    pub first_downbeat: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct KeyEstimate {
    pub tonic: u8,
    pub tonic_name: String,
    pub mode: String,
    pub confidence: f32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct ChordSpan {
    pub start: f64,
    pub end: f64,
    pub label: String,
    pub root: Option<u8>,
    pub quality: String,
    pub bass: Option<u8>,
    pub confidence: f32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct StemNotes {
    pub bass: Vec<NoteEvent>,
    pub vocals: Vec<NoteEvent>,
    pub other: Vec<NoteEvent>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct NoteEvent {
    pub start: f64,
    pub end: f64,
    pub pitch: u8,
    pub velocity: u8,
    pub confidence: f32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct DrumHit {
    pub time: f64,
    pub lane: String,
    pub velocity: u8,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct TimeSpan {
    pub start: f64,
    pub end: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct VocalBeat {
    pub start: f64,
    pub end: f64,
    pub pitch: f32,
    pub voiced: f32,
    pub confidence: f32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct Lyrics {
    pub language: Option<String>,
    pub segments: Vec<LyricSegment>,
    pub note: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct LyricSegment {
    pub start: f64,
    pub end: f64,
    pub text: String,
    pub confidence: f32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct BarFeatures {
    pub start: f64,
    pub end: f64,
    pub chroma: Vec<f32>,
    pub chord: String,
    pub timbre: Vec<f32>,
    pub loudness: f32,
    pub vocal_loudness: f32,
    pub vocals: f32,
    pub onset_density: f32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct StemFiles {
    pub drums: String,
    pub bass: String,
    pub other: String,
    pub vocals: String,
    pub vocals_clean: Vec<CleanVocalRegion>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct CleanVocalRegion {
    pub start: f64,
    pub end: f64,
    pub sha256: String,
    pub model: String,
}

pub fn round3(value: f64) -> f64 {
    (value * 1000.0).round() / 1000.0
}

pub fn round2(value: f32) -> f32 {
    (value * 100.0).round() / 100.0
}

use serde::{Deserialize, Serialize};
use ts_rs::TS;

pub const MAX_RINGS_VOICES: u8 = 4;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub enum RingsModel {
    Modal,
    Sympathetic,
    String,
    Fm,
}

impl RingsModel {
    pub fn pitch_offset_cents(self, note: f32) -> f32 {
        match self {
            Self::Sympathetic => -7.0,
            Self::String => -7.0 + (note - 93.0).max(0.0) * 1.1,
            Self::Modal | Self::Fm => 0.0,
        }
    }

    pub fn index(self) -> i32 {
        match self {
            Self::Modal => 0,
            Self::Sympathetic => 1,
            Self::String => 2,
            Self::Fm => 3,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub enum RingsExciter {
    Strike,
    Noise,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct RingsParams {
    pub model: RingsModel,
    pub structure: f32,
    pub brightness: f32,
    pub damping: f32,
    pub position: f32,
    pub exciter: RingsExciter,
    pub release_damping: f32,
    pub voices: u8,
    pub velocity_amp: f32,
    pub hardness: f32,
    pub width: f32,
    pub level: f32,
    pub transpose_semitones: i8,
    #[serde(default)]
    pub fine_cents: f32,
    #[serde(default)]
    pub pitch_cents: f32,
}

impl Default for RingsParams {
    fn default() -> Self {
        Self {
            model: RingsModel::Modal,
            structure: 0.25,
            brightness: 0.5,
            damping: 0.7,
            position: 0.3,
            exciter: RingsExciter::Strike,
            release_damping: 0.35,
            voices: 4,
            velocity_amp: 0.6,
            hardness: 0.4,
            width: 0.6,
            level: 0.85,
            transpose_semitones: 0,
            fine_cents: 0.0,
            pitch_cents: 0.0,
        }
    }
}

impl RingsParams {
    pub fn validate(&self) -> Result<(), String> {
        for (name, value, low, high) in [
            ("structure", self.structure, 0.0, 1.0),
            ("brightness", self.brightness, 0.0, 1.0),
            ("damping", self.damping, 0.0, 1.0),
            ("position", self.position, 0.0, 1.0),
            ("releaseDamping", self.release_damping, 0.0, 1.0),
            ("velocityAmp", self.velocity_amp, 0.0, 1.0),
            ("hardness", self.hardness, 0.0, 1.0),
            ("width", self.width, 0.0, 1.0),
            ("level", self.level, 0.0, 1.5),
            ("fineCents", self.fine_cents, -100.0, 100.0),
            ("pitchCents", self.pitch_cents, -200.0, 200.0),
        ] {
            if !value.is_finite() || !(low..=high).contains(&value) {
                return Err(format!("{name} must be within {low}..{high}"));
            }
        }

        if !(1..=MAX_RINGS_VOICES).contains(&self.voices) {
            return Err(format!("voices must be within 1..{MAX_RINGS_VOICES}"));
        }

        if !(-24..=24).contains(&self.transpose_semitones) {
            return Err("transposeSemitones must be within -24..24".into());
        }

        Ok(())
    }

    pub fn note_for(&self, pitch: u8) -> f32 {
        let note = f32::from(pitch) + f32::from(self.transpose_semitones);

        note + (self.fine_cents + self.pitch_cents + self.model.pitch_offset_cents(note)) / 100.0
    }
}

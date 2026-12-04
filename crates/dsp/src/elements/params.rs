use serde::{Deserialize, Serialize};
use ts_rs::TS;

pub const MAX_ELEMENTS_VOICES: u8 = 4;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct ElementsParams {
    pub contour: f32,
    pub bow: f32,
    pub bow_timbre: f32,
    pub blow: f32,
    pub blow_flow: f32,
    pub blow_timbre: f32,
    pub strike: f32,
    pub strike_mallet: f32,
    pub strike_timbre: f32,
    pub geometry: f32,
    pub brightness: f32,
    pub damping: f32,
    pub position: f32,
    pub space: f32,
    pub voices: u8,
    #[serde(default)]
    pub mono: bool,
    pub velocity_amp: f32,
    pub level: f32,
    pub transpose_semitones: i8,
    #[serde(default)]
    pub fine_cents: f32,
    #[serde(default)]
    pub pitch_cents: f32,
    #[serde(default)]
    pub glide_s: f32,
}

impl Default for ElementsParams {
    fn default() -> Self {
        Self {
            contour: 0.5,
            bow: 0.0,
            bow_timbre: 0.5,
            blow: 0.0,
            blow_flow: 0.5,
            blow_timbre: 0.5,
            strike: 0.8,
            strike_mallet: 0.5,
            strike_timbre: 0.5,
            geometry: 0.2,
            brightness: 0.5,
            damping: 0.5,
            position: 0.3,
            space: 0.3,
            voices: 3,
            mono: false,
            velocity_amp: 0.6,
            level: 0.85,
            transpose_semitones: 0,
            fine_cents: 0.0,
            pitch_cents: 0.0,
            glide_s: 0.0,
        }
    }
}

impl ElementsParams {
    pub fn validate(&self) -> Result<(), String> {
        for (name, value, low, high) in [
            ("contour", self.contour, 0.0, 1.0),
            ("bow", self.bow, 0.0, 1.0),
            ("bowTimbre", self.bow_timbre, 0.0, 1.0),
            ("blow", self.blow, 0.0, 1.0),
            ("blowFlow", self.blow_flow, 0.0, 1.0),
            ("blowTimbre", self.blow_timbre, 0.0, 1.0),
            ("strike", self.strike, 0.0, 1.0),
            ("strikeMallet", self.strike_mallet, 0.0, 1.0),
            ("strikeTimbre", self.strike_timbre, 0.0, 1.0),
            ("geometry", self.geometry, 0.0, 1.0),
            ("brightness", self.brightness, 0.0, 1.0),
            ("damping", self.damping, 0.0, 1.0),
            ("position", self.position, 0.0, 1.0),
            ("space", self.space, 0.0, 1.0),
            ("velocityAmp", self.velocity_amp, 0.0, 1.0),
            ("level", self.level, 0.0, 1.5),
            ("fineCents", self.fine_cents, -100.0, 100.0),
            ("pitchCents", self.pitch_cents, -200.0, 200.0),
            ("glideS", self.glide_s, 0.0, 2.0),
        ] {
            if !value.is_finite() || !(low..=high).contains(&value) {
                return Err(format!("{name} must be within {low}..{high}"));
            }
        }

        if !(1..=MAX_ELEMENTS_VOICES).contains(&self.voices) {
            return Err(format!("voices must be within 1..{MAX_ELEMENTS_VOICES}"));
        }

        if !(-24..=24).contains(&self.transpose_semitones) {
            return Err("transposeSemitones must be within -24..24".into());
        }

        Ok(())
    }

    pub fn note_for(&self, pitch: u8) -> f32 {
        f32::from(pitch)
            + f32::from(self.transpose_semitones)
            + (self.fine_cents + self.pitch_cents) / 100.0
    }
}

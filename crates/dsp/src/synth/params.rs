use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::instruments::EnvelopeParams;

use super::lfo::LfoShape;
use super::osc::OscWaveform;

pub const SYNTH: &str = "synth";

pub const MAX_UNISON: u8 = 4;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct OscParams {
    pub waveform: OscWaveform,
    pub level: f32,
    pub octave: i8,
    pub semitone: i8,
    pub fine_cents: f32,
    pub pulse_width: f32,
}

impl Default for OscParams {
    fn default() -> Self {
        Self {
            waveform: OscWaveform::Saw,
            level: 0.7,
            octave: 0,
            semitone: 0,
            fine_cents: 0.0,
            pulse_width: 0.5,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub enum SynthFilterMode {
    Svf,
    Ladder,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct SynthFilterParams {
    pub cutoff_hz: f32,
    pub resonance: f32,
    pub env_amount: f32,
    pub env_octaves: f32,
    pub key_track: f32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub mode: Option<SynthFilterMode>,
}

impl Default for SynthFilterParams {
    fn default() -> Self {
        Self {
            cutoff_hz: 2_400.0,
            resonance: 0.9,
            env_amount: 0.35,
            env_octaves: 2.5,
            key_track: 0.5,
            mode: None,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct SynthLfoParams {
    pub shape: LfoShape,
    pub rate_hz: f32,
    pub pitch_semitones: f32,
    pub filter_amount: f32,
}

impl Default for SynthLfoParams {
    fn default() -> Self {
        Self {
            shape: LfoShape::Sine,
            rate_hz: 4.5,
            pitch_semitones: 0.0,
            filter_amount: 0.0,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct SynthParams {
    pub osc1: OscParams,
    pub osc2: OscParams,
    pub sub_level: f32,
    pub noise_level: f32,
    pub unison: u8,
    pub detune_cents: f32,
    pub spread: f32,
    pub filter: SynthFilterParams,
    pub filter_env: EnvelopeParams,
    pub amp_env: EnvelopeParams,
    pub lfo: SynthLfoParams,
    pub glide_s: f32,
    pub mono: bool,
    pub legato: bool,
    pub velocity_amp: f32,
    pub velocity_filter: f32,
}

impl Default for SynthParams {
    fn default() -> Self {
        Self {
            osc1: OscParams::default(),
            osc2: OscParams {
                level: 0.0,
                ..OscParams::default()
            },
            sub_level: 0.0,
            noise_level: 0.0,
            unison: 1,
            detune_cents: 8.0,
            spread: 0.0,
            filter: SynthFilterParams::default(),
            filter_env: EnvelopeParams {
                attack_s: 0.005,
                decay_s: 0.4,
                sustain: 0.6,
                release_s: 0.25,
            },
            amp_env: EnvelopeParams {
                attack_s: 0.01,
                decay_s: 0.2,
                sustain: 0.8,
                release_s: 0.3,
            },
            lfo: SynthLfoParams::default(),
            glide_s: 0.0,
            mono: false,
            legato: false,
            velocity_amp: 0.6,
            velocity_filter: 0.3,
        }
    }
}

impl SynthParams {
    pub fn validate(&self) -> Result<(), String> {
        for (name, osc) in [("osc1", &self.osc1), ("osc2", &self.osc2)] {
            if !(0.0..=1.5).contains(&osc.level) || !osc.level.is_finite() {
                return Err(format!("{name}.level must be within 0..1.5"));
            }

            if !(-3..=3).contains(&osc.octave) {
                return Err(format!("{name}.octave must be within -3..3"));
            }

            if !(-12..=12).contains(&osc.semitone) {
                return Err(format!("{name}.semitone must be within -12..12"));
            }

            if !(-100.0..=100.0).contains(&osc.fine_cents) || !osc.fine_cents.is_finite() {
                return Err(format!("{name}.fineCents must be within -100..100"));
            }

            if !(0.05..=0.95).contains(&osc.pulse_width) || !osc.pulse_width.is_finite() {
                return Err(format!("{name}.pulseWidth must be within 0.05..0.95"));
            }
        }

        if !(0.0..=1.0).contains(&self.sub_level) || !self.sub_level.is_finite() {
            return Err("subLevel must be within 0..1".into());
        }

        if !(0.0..=1.0).contains(&self.noise_level) || !self.noise_level.is_finite() {
            return Err("noiseLevel must be within 0..1".into());
        }

        if !(1..=MAX_UNISON).contains(&self.unison) {
            return Err(format!("unison must be within 1..{MAX_UNISON}"));
        }

        if !(0.0..=40.0).contains(&self.detune_cents) || !self.detune_cents.is_finite() {
            return Err("detuneCents must be within 0..40".into());
        }

        if !(0.0..=1.0).contains(&self.spread) || !self.spread.is_finite() {
            return Err("spread must be within 0..1".into());
        }

        if !(20.0..=20_000.0).contains(&self.filter.cutoff_hz) || !self.filter.cutoff_hz.is_finite()
        {
            return Err("filter.cutoffHz must be within 20..20000".into());
        }

        if !(0.5..=8.0).contains(&self.filter.resonance) || !self.filter.resonance.is_finite() {
            return Err("filter.resonance must be within 0.5..8".into());
        }

        if !(0.0..=1.0).contains(&self.filter.env_amount) || !self.filter.env_amount.is_finite() {
            return Err("filter.envAmount must be within 0..1".into());
        }

        if !(0.0..=6.0).contains(&self.filter.env_octaves) || !self.filter.env_octaves.is_finite() {
            return Err("filter.envOctaves must be within 0..6".into());
        }

        if !(0.0..=1.0).contains(&self.filter.key_track) || !self.filter.key_track.is_finite() {
            return Err("filter.keyTrack must be within 0..1".into());
        }

        for (name, envelope) in [("filterEnv", &self.filter_env), ("ampEnv", &self.amp_env)] {
            envelope.validate(name)?;
        }

        if !(0.01..=20.0).contains(&self.lfo.rate_hz) || !self.lfo.rate_hz.is_finite() {
            return Err("lfo.rateHz must be within 0.01..20".into());
        }

        if !(0.0..=12.0).contains(&self.lfo.pitch_semitones)
            || !self.lfo.pitch_semitones.is_finite()
        {
            return Err("lfo.pitchSemitones must be within 0..12".into());
        }

        if !(0.0..=1.0).contains(&self.lfo.filter_amount) || !self.lfo.filter_amount.is_finite() {
            return Err("lfo.filterAmount must be within 0..1".into());
        }

        if !(0.0..=2.0).contains(&self.glide_s) || !self.glide_s.is_finite() {
            return Err("glideS must be within 0..2".into());
        }

        if !(0.0..=1.0).contains(&self.velocity_amp) || !self.velocity_amp.is_finite() {
            return Err("velocityAmp must be within 0..1".into());
        }

        if !(0.0..=1.0).contains(&self.velocity_filter) || !self.velocity_filter.is_finite() {
            return Err("velocityFilter must be within 0..1".into());
        }

        Ok(())
    }
}

impl EnvelopeParams {
    pub fn validate(&self, base: &str) -> Result<(), String> {
        for (field, value) in [
            ("attackS", self.attack_s),
            ("decayS", self.decay_s),
            ("releaseS", self.release_s),
        ] {
            if !value.is_finite() || !(0.0..=30.0).contains(&value) {
                return Err(format!("{base}.{field} must be within 0..30"));
            }
        }

        if !self.sustain.is_finite() || !(0.0..=1.0).contains(&self.sustain) {
            return Err(format!("{base}.sustain must be within 0..1"));
        }

        Ok(())
    }
}

use serde::{Deserialize, Serialize};
use ts_rs::TS;

pub const DRUM: &str = "drum";

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub enum DrumCircuit {
    #[default]
    Analog,
    Synthetic,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct KickParams {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub model: Option<DrumCircuit>,
    pub tune_hz: f32,
    pub decay_s: f32,
    pub pitch_sweep: f32,
    pub click: f32,
    pub drive: f32,
    pub level_db: f32,
    pub pan: f32,
}

impl Default for KickParams {
    fn default() -> Self {
        Self {
            model: None,
            tune_hz: 48.0,
            decay_s: 0.45,
            pitch_sweep: 2.6,
            click: 0.35,
            drive: 0.5,
            level_db: -3.0,
            pan: 0.0,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct SnareParams {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub model: Option<DrumCircuit>,
    pub tone_hz: f32,
    pub decay_s: f32,
    pub tone_mix: f32,
    pub snap: f32,
    pub level_db: f32,
    pub pan: f32,
}

impl Default for SnareParams {
    fn default() -> Self {
        Self {
            model: None,
            tone_hz: 190.0,
            decay_s: 0.24,
            tone_mix: 0.5,
            snap: 0.5,
            level_db: -6.0,
            pan: 0.0,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct ClapParams {
    pub decay_s: f32,
    pub tone_hz: f32,
    pub spread_ms: f32,
    pub level_db: f32,
    pub pan: f32,
}

impl Default for ClapParams {
    fn default() -> Self {
        Self {
            decay_s: 0.32,
            tone_hz: 1_100.0,
            spread_ms: 9.0,
            level_db: -6.0,
            pan: 0.0,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct HatParams {
    pub decay_s: f32,
    pub metallic: f32,
    pub tone_hz: f32,
    pub level_db: f32,
    pub pan: f32,
}

impl Default for HatParams {
    fn default() -> Self {
        Self {
            decay_s: 0.05,
            metallic: 0.7,
            tone_hz: 8_000.0,
            level_db: -12.0,
            pan: 0.0,
        }
    }
}

impl HatParams {
    pub fn open() -> Self {
        Self {
            decay_s: 0.38,
            ..Self::default()
        }
    }

    pub fn cymbal() -> Self {
        Self {
            decay_s: 0.7,
            metallic: 0.55,
            tone_hz: 4_500.0,
            level_db: -15.0,
            pan: 0.0,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct TomParams {
    pub tune_hz: f32,
    pub decay_s: f32,
    pub pitch_sweep: f32,
    pub noise_mix: f32,
    pub level_db: f32,
    pub pan: f32,
}

impl Default for TomParams {
    fn default() -> Self {
        Self {
            tune_hz: 150.0,
            decay_s: 0.38,
            pitch_sweep: 1.3,
            noise_mix: 0.08,
            level_db: -8.0,
            pan: 0.0,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct PercParams {
    pub tune_hz: f32,
    pub decay_s: f32,
    pub fm_amount: f32,
    pub fm_ratio: f32,
    pub noise_mix: f32,
    pub level_db: f32,
    pub pan: f32,
}

impl Default for PercParams {
    fn default() -> Self {
        Self {
            tune_hz: 800.0,
            decay_s: 0.14,
            fm_amount: 2.5,
            fm_ratio: 3.5,
            noise_mix: 0.15,
            level_db: -10.0,
            pan: 0.0,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct DrumParams {
    pub kick: KickParams,
    pub snare: SnareParams,
    pub clap: ClapParams,
    pub hat_closed: HatParams,
    pub hat_open: HatParams,
    pub cymbal: HatParams,
    pub tom: TomParams,
    pub perc: PercParams,
}

impl Default for DrumParams {
    fn default() -> Self {
        Self {
            kick: KickParams::default(),
            snare: SnareParams::default(),
            clap: ClapParams::default(),
            hat_closed: HatParams::default(),
            hat_open: HatParams::open(),
            cymbal: HatParams::cymbal(),
            tom: TomParams::default(),
            perc: PercParams::default(),
        }
    }
}

impl DrumParams {
    pub fn validate(&self) -> Result<(), String> {
        range("kick.tuneHz", self.kick.tune_hz, 20.0, 120.0)?;
        range("kick.decayS", self.kick.decay_s, 0.02, 2.0)?;
        range("kick.pitchSweep", self.kick.pitch_sweep, 0.0, 5.0)?;
        range("kick.click", self.kick.click, 0.0, 1.0)?;
        range("kick.drive", self.kick.drive, 0.0, 1.0)?;
        level("kick.levelDb", self.kick.level_db)?;
        level("kick.pan", self.kick.pan)?;

        range("snare.toneHz", self.snare.tone_hz, 80.0, 500.0)?;
        range("snare.decayS", self.snare.decay_s, 0.02, 2.0)?;
        range("snare.toneMix", self.snare.tone_mix, 0.0, 1.0)?;
        range("snare.snap", self.snare.snap, 0.0, 1.0)?;
        level("snare.levelDb", self.snare.level_db)?;
        level("snare.pan", self.snare.pan)?;

        range("clap.decayS", self.clap.decay_s, 0.02, 2.0)?;
        range("clap.toneHz", self.clap.tone_hz, 200.0, 4_000.0)?;
        range("clap.spreadMs", self.clap.spread_ms, 2.0, 40.0)?;
        level("clap.levelDb", self.clap.level_db)?;
        level("clap.pan", self.clap.pan)?;

        for (name, hat) in [("hatClosed", &self.hat_closed), ("hatOpen", &self.hat_open)] {
            range(&format!("{name}.decayS"), hat.decay_s, 0.01, 2.0)?;
            range(&format!("{name}.metallic"), hat.metallic, 0.0, 1.0)?;
            range(&format!("{name}.toneHz"), hat.tone_hz, 4_000.0, 16_000.0)?;
            level(&format!("{name}.levelDb"), hat.level_db)?;
            level(&format!("{name}.pan"), hat.pan)?;
        }

        range("cymbal.decayS", self.cymbal.decay_s, 0.1, 6.0)?;
        range("cymbal.metallic", self.cymbal.metallic, 0.0, 1.0)?;
        range("cymbal.toneHz", self.cymbal.tone_hz, 2_000.0, 16_000.0)?;
        level("cymbal.levelDb", self.cymbal.level_db)?;
        level("cymbal.pan", self.cymbal.pan)?;

        range("tom.tuneHz", self.tom.tune_hz, 60.0, 400.0)?;
        range("tom.decayS", self.tom.decay_s, 0.02, 2.0)?;
        range("tom.pitchSweep", self.tom.pitch_sweep, 0.0, 4.0)?;
        range("tom.noiseMix", self.tom.noise_mix, 0.0, 1.0)?;
        level("tom.levelDb", self.tom.level_db)?;
        level("tom.pan", self.tom.pan)?;

        range("perc.tuneHz", self.perc.tune_hz, 100.0, 4_000.0)?;
        range("perc.decayS", self.perc.decay_s, 0.01, 2.0)?;
        range("perc.fmAmount", self.perc.fm_amount, 0.0, 8.0)?;
        range("perc.fmRatio", self.perc.fm_ratio, 0.5, 8.0)?;
        range("perc.noiseMix", self.perc.noise_mix, 0.0, 1.0)?;
        level("perc.levelDb", self.perc.level_db)?;
        level("perc.pan", self.perc.pan)?;

        Ok(())
    }
}

fn range(name: &str, value: f32, min: f32, max: f32) -> Result<(), String> {
    if value.is_finite() && (min..=max).contains(&value) {
        return Ok(());
    }

    Err(format!("{name} must be within {min}..{max}"))
}

fn level(name: &str, value: f32) -> Result<(), String> {
    if value.is_finite() && (-60.0..=6.0).contains(&value) {
        return Ok(());
    }

    Err(format!("{name} must be within -60..6"))
}

use serde::{Deserialize, Serialize};
use ts_rs::TS;

pub const ZZFX: &str = "zzfx";

pub const DEFAULT_ZZFX: [f32; 20] = [
    1.0, 0.05, 220.0, 0.0, 0.0, 0.1, 0.0, 1.5, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0,
    0.0, 0.0,
];

pub const ZZFX_FIELDS: [&str; 20] = [
    "volume",
    "randomness",
    "frequency",
    "attack",
    "sustain",
    "release",
    "shape",
    "shapeCurve",
    "slide",
    "deltaSlide",
    "pitchJump",
    "pitchJumpTime",
    "repeatTime",
    "noise",
    "modulation",
    "bitCrush",
    "delay",
    "sustainVolume",
    "decay",
    "tremolo",
];

// In `ZZFX_FIELDS` order; keys match case-insensitively; the TS recipe parser mirrors this table.
pub const ZZFX_FIELD_ALIASES: [&[&str]; 20] = [
    &["v", "volume"],
    &["rnd", "randomness"],
    &["freq", "frequency"],
    &["a", "attack"],
    &["sus", "sustain"],
    &["rel", "release"],
    &["shape", "wave"],
    &["curve", "shapecurve"],
    &["slide"],
    &["dslide", "deltaslide"],
    &["jump", "pitchjump"],
    &["jumptime", "pitchjumptime"],
    &["repeat", "repeattime"],
    &["noise"],
    &["mod", "modulation"],
    &["crush", "bitcrush"],
    &["delay"],
    &["svolume", "sustainvolume"],
    &["decay"],
    &["trem", "tremolo"],
];

pub mod ranges {
    pub const VOLUME: (f32, f32) = (0.0, 5.0);
    pub const RANDOMNESS: (f32, f32) = (0.0, 2.0);
    pub const FREQUENCY: (f32, f32) = (20.0, 20_000.0);
    pub const ATTACK: (f32, f32) = (0.0, 10.0);
    pub const SUSTAIN: (f32, f32) = (0.0, 10.0);
    pub const RELEASE: (f32, f32) = (0.0, 10.0);
    pub const SHAPE: (f32, f32) = (0.0, 4.0);
    pub const SHAPE_CURVE: (f32, f32) = (0.0, 3.0);
    pub const SLIDE: (f32, f32) = (-1_000.0, 1_000.0);
    pub const DELTA_SLIDE: (f32, f32) = (-1_000.0, 1_000.0);
    pub const PITCH_JUMP: (f32, f32) = (-1_000.0, 1_000.0);
    pub const PITCH_JUMP_TIME: (f32, f32) = (0.0, 10.0);
    pub const REPEAT_TIME: (f32, f32) = (0.0, 10.0);
    pub const NOISE: (f32, f32) = (0.0, 2.0);
    pub const MODULATION: (f32, f32) = (0.0, 2.0);
    pub const BIT_CRUSH: (f32, f32) = (0.0, 32.0);
    pub const DELAY: (f32, f32) = (0.0, 10.0);
    pub const SUSTAIN_VOLUME: (f32, f32) = (0.0, 1.0);
    pub const DECAY: (f32, f32) = (0.0, 10.0);
    pub const TREMOLO: (f32, f32) = (0.0, 1.0);
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct ZzfxParams {
    pub volume: f32,
    pub randomness: f32,
    pub frequency: f32,
    pub attack: f32,
    pub sustain: f32,
    pub release: f32,
    // 0 sine, 1 triangle, 2 saw, 3 clamped tan, 4 noise.
    pub shape: f32,
    pub shape_curve: f32,
    pub slide: f32,
    pub delta_slide: f32,
    pub pitch_jump: f32,
    pub pitch_jump_time: f32,
    pub repeat_time: f32,
    pub noise: f32,
    pub modulation: f32,
    pub bit_crush: f32,
    pub delay: f32,
    pub sustain_volume: f32,
    pub decay: f32,
    pub tremolo: f32,
}

impl Default for ZzfxParams {
    fn default() -> Self {
        Self::from_array(&DEFAULT_ZZFX)
    }
}

impl ZzfxParams {
    pub fn from_array(values: &[f32; 20]) -> Self {
        Self {
            volume: values[0],
            randomness: values[1],
            frequency: values[2],
            attack: values[3],
            sustain: values[4],
            release: values[5],
            shape: values[6],
            shape_curve: values[7],
            slide: values[8],
            delta_slide: values[9],
            pitch_jump: values[10],
            pitch_jump_time: values[11],
            repeat_time: values[12],
            noise: values[13],
            modulation: values[14],
            bit_crush: values[15],
            delay: values[16],
            sustain_volume: values[17],
            decay: values[18],
            tremolo: values[19],
        }
    }

    pub fn to_array(&self) -> [f32; 20] {
        [
            self.volume,
            self.randomness,
            self.frequency,
            self.attack,
            self.sustain,
            self.release,
            self.shape,
            self.shape_curve,
            self.slide,
            self.delta_slide,
            self.pitch_jump,
            self.pitch_jump_time,
            self.repeat_time,
            self.noise,
            self.modulation,
            self.bit_crush,
            self.delay,
            self.sustain_volume,
            self.decay,
            self.tremolo,
        ]
    }

    pub fn field(&self, name: &str) -> Option<f32> {
        let index = ZZFX_FIELDS.iter().position(|field| *field == name)?;

        Some(self.to_array()[index])
    }

    pub fn validate(&self) -> Result<(), String> {
        range("volume", self.volume, ranges::VOLUME.0, ranges::VOLUME.1)?;
        range(
            "randomness",
            self.randomness,
            ranges::RANDOMNESS.0,
            ranges::RANDOMNESS.1,
        )?;
        range(
            "frequency",
            self.frequency,
            ranges::FREQUENCY.0,
            ranges::FREQUENCY.1,
        )?;
        range("attack", self.attack, ranges::ATTACK.0, ranges::ATTACK.1)?;
        range(
            "sustain",
            self.sustain,
            ranges::SUSTAIN.0,
            ranges::SUSTAIN.1,
        )?;
        range(
            "release",
            self.release,
            ranges::RELEASE.0,
            ranges::RELEASE.1,
        )?;
        integer("shape", self.shape, ranges::SHAPE.0, ranges::SHAPE.1)?;
        range(
            "shapeCurve",
            self.shape_curve,
            ranges::SHAPE_CURVE.0,
            ranges::SHAPE_CURVE.1,
        )?;
        range("slide", self.slide, ranges::SLIDE.0, ranges::SLIDE.1)?;
        range(
            "deltaSlide",
            self.delta_slide,
            ranges::DELTA_SLIDE.0,
            ranges::DELTA_SLIDE.1,
        )?;
        range(
            "pitchJump",
            self.pitch_jump,
            ranges::PITCH_JUMP.0,
            ranges::PITCH_JUMP.1,
        )?;
        range(
            "pitchJumpTime",
            self.pitch_jump_time,
            ranges::PITCH_JUMP_TIME.0,
            ranges::PITCH_JUMP_TIME.1,
        )?;
        range(
            "repeatTime",
            self.repeat_time,
            ranges::REPEAT_TIME.0,
            ranges::REPEAT_TIME.1,
        )?;
        range("noise", self.noise, ranges::NOISE.0, ranges::NOISE.1)?;
        range(
            "modulation",
            self.modulation,
            ranges::MODULATION.0,
            ranges::MODULATION.1,
        )?;
        range(
            "bitCrush",
            self.bit_crush,
            ranges::BIT_CRUSH.0,
            ranges::BIT_CRUSH.1,
        )?;
        range("delay", self.delay, ranges::DELAY.0, ranges::DELAY.1)?;
        range(
            "sustainVolume",
            self.sustain_volume,
            ranges::SUSTAIN_VOLUME.0,
            ranges::SUSTAIN_VOLUME.1,
        )?;
        range("decay", self.decay, ranges::DECAY.0, ranges::DECAY.1)?;
        range(
            "tremolo",
            self.tremolo,
            ranges::TREMOLO.0,
            ranges::TREMOLO.1,
        )?;

        Ok(())
    }
}

fn range(field: &str, value: f32, min: f32, max: f32) -> Result<(), String> {
    if value.is_finite() && (min..=max).contains(&value) {
        return Ok(());
    }

    Err(format!("zzfx {field} must be within {min}..{max}"))
}

fn integer(field: &str, value: f32, min: f32, max: f32) -> Result<(), String> {
    if value.is_finite() && value.fract() == 0.0 && (min..=max).contains(&value) {
        return Ok(());
    }

    Err(format!("zzfx {field} must be within {min}..{max}"))
}

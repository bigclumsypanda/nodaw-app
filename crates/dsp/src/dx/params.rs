use serde::{Deserialize, Serialize};
use ts_rs::TS;

use mi_plaits_dsp::fm::patch::{Envelope, KeyboardScaling, ModulationParameters, Operator, Patch};

pub const DX_OPERATORS: usize = 6;
pub const DX_ALGORITHMS: u8 = 32;
pub const MAX_DX_VOICES: u8 = 16;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct DxEnvelopeParams {
    pub rates: [u8; 4],
    pub levels: [u8; 4],
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct DxOperatorParams {
    pub envelope: DxEnvelopeParams,
    pub level: u8,
    pub fixed: bool,
    pub coarse: u8,
    pub fine: u8,
    pub detune: i8,
    pub velocity_sensitivity: u8,
    pub amp_mod_sensitivity: u8,
    pub rate_scaling: u8,
    pub break_point: u8,
    pub left_depth: u8,
    pub right_depth: u8,
    // Level scaling curves: 0 = -lin, 1 = -exp, 2 = +exp, 3 = +lin.
    pub left_curve: u8,
    pub right_curve: u8,
}

impl Default for DxOperatorParams {
    fn default() -> Self {
        Self {
            envelope: DxEnvelopeParams {
                rates: [99, 99, 99, 99],
                levels: [99, 99, 99, 0],
            },
            level: 0,
            fixed: false,
            coarse: 1,
            fine: 0,
            detune: 0,
            velocity_sensitivity: 0,
            amp_mod_sensitivity: 0,
            rate_scaling: 0,
            break_point: 39,
            left_depth: 0,
            right_depth: 0,
            left_curve: 0,
            right_curve: 0,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct DxLfoParams {
    pub rate: u8,
    pub delay: u8,
    pub pitch_depth: u8,
    pub amp_depth: u8,
    pub sync: bool,
    // 0 = triangle, 1 = saw down, 2 = saw up, 3 = square, 4 = sine, 5 = sample and hold.
    pub waveform: u8,
    pub pitch_sensitivity: u8,
}

impl Default for DxLfoParams {
    fn default() -> Self {
        Self {
            rate: 35,
            delay: 0,
            pitch_depth: 0,
            amp_depth: 0,
            sync: true,
            waveform: 0,
            pitch_sensitivity: 3,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct DxParams {
    pub algorithm: u8,
    pub feedback: u8,
    pub osc_sync: bool,
    pub operators: Vec<DxOperatorParams>,
    pub pitch_envelope: DxEnvelopeParams,
    pub lfo: DxLfoParams,
    pub transpose: i8,
    pub level: f32,
    pub voices: u8,
    #[serde(default)]
    pub mono: bool,
    #[serde(default)]
    pub fine_cents: f32,
    #[serde(default)]
    pub pitch_cents: f32,
    #[serde(default)]
    pub glide_s: f32,
    #[serde(default = "neutral")]
    pub brightness: f32,
    #[serde(default)]
    pub attack: f32,
    #[serde(default)]
    pub release: f32,
    #[serde(default)]
    pub character: f32,
    #[serde(default)]
    pub motion: f32,
}

fn neutral() -> f32 {
    0.5
}

impl Default for DxParams {
    fn default() -> Self {
        let mut carrier = DxOperatorParams {
            level: 99,
            ..DxOperatorParams::default()
        };

        carrier.envelope = DxEnvelopeParams {
            rates: [99, 50, 35, 60],
            levels: [99, 85, 70, 0],
        };

        let mut operators = vec![DxOperatorParams::default(); DX_OPERATORS];

        operators[0] = carrier;

        Self {
            algorithm: 32,
            feedback: 0,
            osc_sync: true,
            operators,
            pitch_envelope: DxEnvelopeParams {
                rates: [99, 99, 99, 99],
                levels: [50, 50, 50, 50],
            },
            lfo: DxLfoParams::default(),
            transpose: 0,
            level: 0.85,
            voices: 8,
            mono: false,
            fine_cents: 0.0,
            pitch_cents: 0.0,
            glide_s: 0.0,
            brightness: 0.5,
            attack: 0.0,
            release: 0.0,
            character: 0.0,
            motion: 0.0,
        }
    }
}

const SLOW_ATTACK_RATE: f32 = 38.0;
const LONG_RELEASE_RATE: f32 = 20.0;
const FADED_LEVEL: u8 = 30;
const INSTANT_RATE: f32 = 99.0;
const FEEDBACK_MACRO_RANGE: f32 = 4.0;
const FEEDBACK_LEVEL_RANGE: f32 = 20.0;

impl DxParams {
    pub fn validate(&self) -> Result<(), String> {
        if !(1..=DX_ALGORITHMS).contains(&self.algorithm) {
            return Err(format!("algorithm must be within 1..{DX_ALGORITHMS}"));
        }

        if self.feedback > 7 {
            return Err("feedback must be within 0..7".into());
        }

        if self.operators.len() != DX_OPERATORS {
            return Err(format!(
                "operators must hold exactly {DX_OPERATORS} entries"
            ));
        }

        for (index, operator) in self.operators.iter().enumerate() {
            operator.validate(&format!("operators[{index}]"))?;
        }

        envelope_valid(&self.pitch_envelope, "pitchEnvelope")?;
        self.lfo.validate()?;

        if !(-24..=24).contains(&self.transpose) {
            return Err("transpose must be within -24..24".into());
        }

        if !(1..=MAX_DX_VOICES).contains(&self.voices) {
            return Err(format!("voices must be within 1..{MAX_DX_VOICES}"));
        }

        for (name, value, low, high) in [
            ("level", self.level, 0.0, 1.5),
            ("fineCents", self.fine_cents, -100.0, 100.0),
            ("pitchCents", self.pitch_cents, -200.0, 200.0),
            ("glideS", self.glide_s, 0.0, 2.0),
            ("brightness", self.brightness, 0.0, 1.0),
            ("attack", self.attack, -1.0, 1.0),
            ("release", self.release, -1.0, 1.0),
            ("character", self.character, -1.0, 1.0),
            ("motion", self.motion, 0.0, 1.0),
        ] {
            if !value.is_finite() || !(low..=high).contains(&value) {
                return Err(format!("{name} must be within {low}..{high}"));
            }
        }

        Ok(())
    }

    // The core stores operator 6 first; `topology` answers in hardware numbering (operator 1 = index 0).
    pub fn patch(&self, topology: &impl DxTopology) -> Patch {
        let mut patch = Patch::new();
        let feedback =
            i32::from(self.feedback) + (self.character * FEEDBACK_MACRO_RANGE).round() as i32;
        let feedback_level = (self.character * FEEDBACK_LEVEL_RANGE).round() as i32;

        for (index, operator) in self.operators.iter().enumerate() {
            let mut core = operator.core();

            if topology.is_carrier(self.algorithm, index) {
                core.envelope.rate[0] =
                    toward(core.envelope.rate[0], SLOW_ATTACK_RATE, self.attack);

                for stage in 1..4 {
                    if stage == 3 || operator.envelope.levels[stage] < FADED_LEVEL {
                        core.envelope.rate[stage] =
                            toward(core.envelope.rate[stage], LONG_RELEASE_RATE, self.release);
                    }
                }
            }

            if topology.is_feedback_source(self.algorithm, index) {
                core.level = (i32::from(core.level) + feedback_level).clamp(0, 99) as u8;
            }

            patch.op[DX_OPERATORS - 1 - index] = core;
        }

        patch.pitch_envelope = Envelope {
            rate: self.pitch_envelope.rates,
            level: self.pitch_envelope.levels,
        };
        patch.algorithm = self.algorithm - 1;
        patch.feedback = feedback.clamp(0, 7) as u8;
        patch.reset_phase = u8::from(self.osc_sync);
        patch.modulations = ModulationParameters {
            delay: self.lfo.delay,
            rate: self.lfo.rate,
            pitch_mod_depth: self.lfo.pitch_depth,
            amp_mod_depth: self.lfo.amp_depth,
            reset_phase: u8::from(self.lfo.sync),
            waveform: self.lfo.waveform,
            pitch_mod_sensitivity: self.lfo.pitch_sensitivity,
        };
        patch.transpose = (i16::from(self.transpose) + 24) as u8;
        patch.active_operators = 0x3F;

        patch
    }
}

pub trait DxTopology {
    fn is_carrier(&self, algorithm: u8, operator: usize) -> bool;
    fn is_feedback_source(&self, algorithm: u8, operator: usize) -> bool;
}

fn toward(rate: u8, slow: f32, amount: f32) -> u8 {
    let rate = f32::from(rate);
    let target = if amount >= 0.0 { slow } else { INSTANT_RATE };

    (rate + (target - rate) * amount.abs())
        .round()
        .clamp(0.0, 99.0) as u8
}

fn envelope_valid(envelope: &DxEnvelopeParams, name: &str) -> Result<(), String> {
    if envelope
        .rates
        .iter()
        .chain(&envelope.levels)
        .any(|value| *value > 99)
    {
        return Err(format!("{name} rates and levels must be within 0..99"));
    }

    Ok(())
}

impl DxOperatorParams {
    fn validate(&self, name: &str) -> Result<(), String> {
        envelope_valid(&self.envelope, &format!("{name}.envelope"))?;

        for (field, value, high) in [
            ("level", self.level, 99),
            ("coarse", self.coarse, 31),
            ("fine", self.fine, 99),
            ("velocitySensitivity", self.velocity_sensitivity, 7),
            ("ampModSensitivity", self.amp_mod_sensitivity, 3),
            ("rateScaling", self.rate_scaling, 7),
            ("breakPoint", self.break_point, 99),
            ("leftDepth", self.left_depth, 99),
            ("rightDepth", self.right_depth, 99),
            ("leftCurve", self.left_curve, 3),
            ("rightCurve", self.right_curve, 3),
        ] {
            if value > high {
                return Err(format!("{name}.{field} must be within 0..{high}"));
            }
        }

        if !(-7..=7).contains(&self.detune) {
            return Err(format!("{name}.detune must be within -7..7"));
        }

        Ok(())
    }

    fn core(&self) -> Operator {
        Operator {
            envelope: Envelope {
                rate: self.envelope.rates,
                level: self.envelope.levels,
            },
            keyboard_scaling: KeyboardScaling {
                left_depth: self.left_depth,
                right_depth: self.right_depth,
                left_curve: self.left_curve,
                right_curve: self.right_curve,
                break_point: self.break_point,
            },
            rate_scaling: self.rate_scaling,
            amp_mod_sensitivity: self.amp_mod_sensitivity,
            velocity_sensitivity: self.velocity_sensitivity,
            level: self.level,
            mode: u8::from(self.fixed),
            coarse: self.coarse,
            fine: self.fine,
            detune: (self.detune + 7) as u8,
        }
    }
}

impl DxLfoParams {
    fn validate(&self) -> Result<(), String> {
        for (field, value, high) in [
            ("rate", self.rate, 99),
            ("delay", self.delay, 99),
            ("pitchDepth", self.pitch_depth, 99),
            ("ampDepth", self.amp_depth, 99),
            ("waveform", self.waveform, 5),
            ("pitchSensitivity", self.pitch_sensitivity, 7),
        ] {
            if value > high {
                return Err(format!("lfo.{field} must be within 0..{high}"));
            }
        }

        Ok(())
    }
}

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::plan::AutomationParam;
use crate::traits::Effect;

pub const BITCRUSH: &str = "bitcrush";

const FIRST_FRAME: f32 = 64.0;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct BitcrushParams {
    pub bits: f32,
    pub downsample: f32,
    pub amount: f32,
    pub mix: f32,
}

impl Default for BitcrushParams {
    fn default() -> Self {
        Self {
            bits: 8.0,
            downsample: 4.0,
            amount: 1.0,
            mix: 1.0,
        }
    }
}

pub(crate) struct BitcrushEffect {
    bits: f32,
    downsample: f32,
    amount: f32,
    mix: f32,
    phase: f32,
    held: [f32; 2],
    base: (f32, f32),
}

impl BitcrushEffect {
    pub(crate) fn new(params: &BitcrushParams) -> Result<Self, String> {
        let checks = [
            ("bits", params.bits, 1.0, 16.0),
            ("downsample", params.downsample, 1.0, 64.0),
            ("amount", params.amount, 0.0, 1.0),
            ("mix", params.mix, 0.0, 1.0),
        ];

        for (name, value, low, high) in checks {
            if !value.is_finite() || value < low || value > high {
                return Err(format!("bitcrush.{name} must be within {low}..{high}"));
            }
        }

        Ok(Self {
            bits: params.bits,
            downsample: params.downsample,
            amount: params.amount,
            mix: params.mix,
            phase: FIRST_FRAME,
            held: [0.0; 2],
            base: (params.amount, params.mix),
        })
    }
}

impl Effect for BitcrushEffect {
    fn render(&mut self, input: &[f32], output: &mut [f32], frames: usize, _sample_rate: f32) {
        if self.amount <= 0.0 || self.mix <= 0.0 {
            output[..frames * 2].copy_from_slice(&input[..frames * 2]);
            self.phase = FIRST_FRAME;

            return;
        }

        let bits = 16.0 + (self.bits - 16.0) * self.amount;
        let hold = 1.0 + (self.downsample - 1.0) * self.amount;
        let steps = libm::powf(2.0, bits - 1.0);

        for index in 0..frames {
            self.phase += 1.0;

            if self.phase >= hold {
                self.phase -= hold;

                if self.phase >= hold {
                    self.phase = 0.0;
                }

                for channel in 0..2 {
                    let sample = input[index * 2 + channel].clamp(-1.0, 1.0);

                    self.held[channel] = libm::roundf(sample * steps) / steps;
                }
            }

            for channel in 0..2 {
                let dry = input[index * 2 + channel];

                output[index * 2 + channel] = dry + (self.held[channel] - dry) * self.mix;
            }
        }
    }

    fn reset(&mut self) {
        self.phase = FIRST_FRAME;
        self.held = [0.0; 2];
    }

    fn adopt(&mut self, next: &mut dyn Effect) -> bool {
        let Some(next) = next.as_any_mut().and_then(|any| any.downcast_mut::<Self>()) else {
            return false;
        };

        self.bits = next.bits;
        self.downsample = next.downsample;
        self.amount = next.amount;
        self.mix = next.mix;
        self.base = next.base;

        true
    }

    fn as_any_mut(&mut self) -> Option<&mut dyn std::any::Any> {
        Some(self)
    }

    fn automation_reset(&mut self) {
        (self.amount, self.mix) = self.base;
    }

    fn automate(&mut self, param: AutomationParam, value: f32) {
        match param {
            AutomationParam::Amount => self.amount = value.clamp(0.0, 1.0),
            AutomationParam::Mix => self.mix = value.clamp(0.0, 1.0),
            _ => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn render(params: &BitcrushParams, input: &[f32]) -> Vec<f32> {
        let mut effect = BitcrushEffect::new(params).expect("valid");
        let mut output = vec![0.0; input.len()];

        effect.render(input, &mut output, input.len() / 2, 48_000.0);

        output
    }

    #[test]
    fn quantises_and_holds() {
        let params = BitcrushParams {
            bits: 2.0,
            downsample: 4.0,
            ..BitcrushParams::default()
        };
        let input: Vec<f32> = (0..64)
            .flat_map(|index| [index as f32 / 64.0, 0.0])
            .collect();
        let output = render(&params, &input);
        let distinct: std::collections::BTreeSet<i32> = output
            .iter()
            .step_by(2)
            .map(|value| (value * 1000.0) as i32)
            .collect();

        assert!(distinct.len() <= 3, "{distinct:?}");
        assert_eq!(output[2], output[4]);
    }

    #[test]
    fn zero_amount_is_almost_clean_and_zero_mix_is_exact() {
        let input: Vec<f32> = (0..256)
            .map(|index| libm::sinf(index as f32 * 0.1) * 0.5)
            .collect();
        let clean = BitcrushParams {
            amount: 0.0,
            ..BitcrushParams::default()
        };

        assert!(render(&clean, &input)
            .iter()
            .zip(&input)
            .all(|(out, inp)| (out - inp).abs() < 1.0e-4));

        let dry = BitcrushParams {
            mix: 0.0,
            ..BitcrushParams::default()
        };

        assert_eq!(render(&dry, &input), input);
    }
}

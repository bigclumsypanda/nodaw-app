use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::dsp::gain_from_db;
use crate::traits::Effect;

pub const LOUDNESS_GAIN: &str = "loudnessGain";

pub const MIN_GAIN_DB: f32 = -24.0;
pub const MAX_GAIN_DB: f32 = 24.0;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct LoudnessGainParams {
    pub gain_db: f32,
}

impl Default for LoudnessGainParams {
    fn default() -> Self {
        Self { gain_db: 0.0 }
    }
}

const GAIN_RAMP_FRAMES: f32 = 240.0;

pub(crate) struct LoudnessGainEffect {
    gain: f32,
    target: f32,
    step: f32,
}

impl LoudnessGainEffect {
    pub(crate) fn new(params: &LoudnessGainParams, _sample_rate: f32) -> Result<Self, String> {
        if !(MIN_GAIN_DB..=MAX_GAIN_DB).contains(&params.gain_db) || !params.gain_db.is_finite() {
            return Err(format!(
                "loudnessGain.gainDb must be within {MIN_GAIN_DB}..{MAX_GAIN_DB}"
            ));
        }

        Ok(Self {
            gain: gain_from_db(params.gain_db),
            target: gain_from_db(params.gain_db),
            step: 0.0,
        })
    }
}

impl Effect for LoudnessGainEffect {
    fn render(&mut self, input: &[f32], output: &mut [f32], frames: usize, _sample_rate: f32) {
        if self.gain == self.target {
            for index in 0..frames * 2 {
                output[index] = input[index] * self.gain;
            }

            return;
        }

        for index in 0..frames {
            let reached = (self.target - self.gain).abs() <= self.step.abs();

            self.gain = if reached {
                self.target
            } else {
                self.gain + self.step
            };
            output[index * 2] = input[index * 2] * self.gain;
            output[index * 2 + 1] = input[index * 2 + 1] * self.gain;
        }
    }

    fn reset(&mut self) {
        self.gain = self.target;
    }

    fn adopt(&mut self, next: &mut dyn Effect) -> bool {
        let Some(next) = next.as_any_mut().and_then(|any| any.downcast_mut::<Self>()) else {
            return false;
        };

        self.target = next.target;
        self.step = (self.target - self.gain) / GAIN_RAMP_FRAMES;

        true
    }

    fn as_any_mut(&mut self) -> Option<&mut dyn std::any::Any> {
        Some(self)
    }
}

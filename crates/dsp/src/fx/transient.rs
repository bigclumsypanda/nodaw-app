use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::dsp::{flush_denormal, gain_from_db};
use crate::traits::Effect;

pub const TRANSIENT: &str = "transient";

const FAST_MS: f32 = 5.0;
const SLOW_MS: f32 = 120.0;
const SHAPE_DB: f32 = 9.0;
const FULL_TRANSIENT: f32 = 2.0;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct TransientParams {
    pub attack: f32,
    pub sustain: f32,
    pub output_db: f32,
}

impl Default for TransientParams {
    fn default() -> Self {
        Self {
            attack: 0.0,
            sustain: 0.0,
            output_db: 0.0,
        }
    }
}

struct RmsFollower {
    mean_square: f32,
    coefficient: f32,
}

impl RmsFollower {
    fn new(milliseconds: f32, sample_rate: f32) -> Self {
        Self {
            mean_square: 0.0,
            coefficient: 1.0 - libm::expf(-1.0 / (milliseconds * 0.001 * sample_rate)),
        }
    }

    fn reset(&mut self) {
        self.mean_square = 0.0;
    }

    #[inline(always)]
    fn next(&mut self, magnitude: f32) -> f32 {
        let square = (magnitude * magnitude).min(1.0e12);

        self.mean_square =
            flush_denormal(self.mean_square + self.coefficient * (square - self.mean_square));

        libm::sqrtf(self.mean_square)
    }
}

pub(crate) struct TransientEffect {
    attack: f32,
    sustain: f32,
    output: f32,
    fast: RmsFollower,
    slow: RmsFollower,
}

impl TransientEffect {
    pub(crate) fn new(params: &TransientParams, sample_rate: f32) -> Result<Self, String> {
        if !(-1.0..=1.0).contains(&params.attack) || !params.attack.is_finite() {
            return Err("transient.attack must be within -1..1".into());
        }

        if !(-1.0..=1.0).contains(&params.sustain) || !params.sustain.is_finite() {
            return Err("transient.sustain must be within -1..1".into());
        }

        if !(-12.0..=12.0).contains(&params.output_db) || !params.output_db.is_finite() {
            return Err("transient.outputDb must be within -12..12".into());
        }

        Ok(Self {
            attack: params.attack,
            sustain: params.sustain,
            output: gain_from_db(params.output_db),
            fast: RmsFollower::new(FAST_MS, sample_rate),
            slow: RmsFollower::new(SLOW_MS, sample_rate),
        })
    }

    #[inline(always)]
    fn gain(&mut self, magnitude: f32) -> f32 {
        let fast = self.fast.next(magnitude);
        let slow = self.slow.next(magnitude);
        let difference = (fast - slow) / (slow + 5.0e-4);
        let punch = (difference / FULL_TRANSIENT).clamp(0.0, 1.0);
        let tail = (-difference).clamp(0.0, 1.0);
        let gain_db = self.attack * SHAPE_DB * punch + self.sustain * SHAPE_DB * tail;

        self.output * gain_from_db(gain_db)
    }
}

impl Effect for TransientEffect {
    fn render(&mut self, input: &[f32], output: &mut [f32], frames: usize, _sample_rate: f32) {
        for index in 0..frames {
            let dry_left = input[index * 2];
            let dry_right = input[index * 2 + 1];
            let magnitude = dry_left.abs().max(dry_right.abs());
            let gain = self.gain(magnitude);

            output[index * 2] = dry_left * gain;
            output[index * 2 + 1] = dry_right * gain;
        }
    }

    fn reset(&mut self) {
        self.fast.reset();
        self.slow.reset();
    }
}

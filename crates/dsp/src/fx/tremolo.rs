use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::plan::AutomationParam;
use crate::traits::Effect;

pub const TREMOLO: &str = "tremolo";

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct TremoloParams {
    pub rate_hz: f32,
    pub depth: f32,
    pub spread: f32,
}

impl Default for TremoloParams {
    fn default() -> Self {
        Self {
            rate_hz: 4.5,
            depth: 0.4,
            spread: 0.5,
        }
    }
}

pub(crate) struct TremoloEffect {
    phase: f32,
    increment: f32,
    depth: f32,
    offset: f32,
    base_depth: f32,
}

impl TremoloEffect {
    pub(crate) fn new(params: &TremoloParams, sample_rate: f32) -> Result<Self, String> {
        if !(0.1..=15.0).contains(&params.rate_hz) || !params.rate_hz.is_finite() {
            return Err("tremolo.rateHz must be within 0.1..15".into());
        }

        if !(0.0..=1.0).contains(&params.depth) || !params.depth.is_finite() {
            return Err("tremolo.depth must be within 0..1".into());
        }

        if !(0.0..=1.0).contains(&params.spread) || !params.spread.is_finite() {
            return Err("tremolo.spread must be within 0..1".into());
        }

        Ok(Self {
            phase: 0.0,
            increment: params.rate_hz / sample_rate,
            depth: params.depth,
            offset: params.spread * 0.5,
            base_depth: params.depth,
        })
    }

    #[inline(always)]
    fn gain(&self, phase: f32) -> f32 {
        let wave = 0.5 - 0.5 * libm::cosf(core::f32::consts::TAU * phase);

        1.0 - self.depth * wave
    }
}

impl Effect for TremoloEffect {
    fn render(&mut self, input: &[f32], output: &mut [f32], frames: usize, _sample_rate: f32) {
        for index in 0..frames {
            let left_gain = self.gain(self.phase);
            let right_gain = self.gain(self.phase + self.offset);

            output[index * 2] = input[index * 2] * left_gain;
            output[index * 2 + 1] = input[index * 2 + 1] * right_gain;
            self.phase += self.increment;

            if self.phase >= 1.0 {
                self.phase -= 1.0;
            }
        }
    }

    fn reset(&mut self) {
        self.phase = 0.0;
    }

    fn automation_reset(&mut self) {
        self.depth = self.base_depth;
    }

    fn automate(&mut self, param: AutomationParam, value: f32) {
        if param == AutomationParam::Depth {
            self.depth = value.clamp(0.0, 1.0);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn render(params: &TremoloParams, block: usize) -> Vec<f32> {
        let mut effect = TremoloEffect::new(params, 48_000.0).expect("valid");
        let frames = 9_600;
        let input = vec![0.5f32; frames * 2];
        let mut output = vec![0.0f32; frames * 2];

        for start in (0..frames).step_by(block) {
            let count = block.min(frames - start);

            effect.render(
                &input[start * 2..(start + count) * 2],
                &mut output[start * 2..(start + count) * 2],
                count,
                48_000.0,
            );
        }

        output
    }

    #[test]
    fn zero_depth_passes_through_and_blocks_do_not_matter() {
        let still = TremoloParams {
            depth: 0.0,
            ..TremoloParams::default()
        };

        assert!(render(&still, 128).iter().all(|sample| *sample == 0.5));
        assert_eq!(
            render(&TremoloParams::default(), 1),
            render(&TremoloParams::default(), 333)
        );
    }

    #[test]
    fn depth_sets_the_dip_and_spread_offsets_the_right_channel() {
        let params = TremoloParams {
            rate_hz: 5.0,
            depth: 0.6,
            spread: 1.0,
        };
        let output = render(&params, 256);
        let left_min = output.iter().step_by(2).copied().fold(f32::MAX, f32::min);

        assert!((left_min - 0.5 * 0.4).abs() < 1e-3);
        let half = (48_000.0 / 5.0 / 2.0) as usize;

        assert!(output[half * 2] < 0.25 && output[half * 2 + 1] > 0.49);
    }
}

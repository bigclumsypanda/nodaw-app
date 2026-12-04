use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::dsp::filter::Svf;
use crate::plan::AutomationParam;
use crate::traits::Effect;

pub const FILTER: &str = "filter";

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub enum ChannelFilterMode {
    Lowpass,
    Highpass,
    Bandpass,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct ChannelFilterParams {
    pub mode: ChannelFilterMode,
    pub cutoff_hz: f32,
    pub resonance: f32,
    pub mix: f32,
}

impl Default for ChannelFilterParams {
    fn default() -> Self {
        Self {
            mode: ChannelFilterMode::Lowpass,
            cutoff_hz: 20_000.0,
            resonance: 0.707,
            mix: 1.0,
        }
    }
}

const GLIDE_MS: f32 = 2.0;

pub(crate) struct ChannelFilterEffect {
    mode: ChannelFilterMode,
    left: Svf,
    right: Svf,
    log_cutoff: f32,
    log_target: f32,
    resonance: f32,
    mix: f32,
    mix_target: f32,
    glide: f32,
    base: (f32, f32, f32),
}

impl ChannelFilterEffect {
    pub(crate) fn new(params: &ChannelFilterParams, sample_rate: f32) -> Result<Self, String> {
        if !(20.0..=20_000.0).contains(&params.cutoff_hz) {
            return Err("filter.cutoffHz must be within 20..20000".into());
        }

        if !(0.5..=10.0).contains(&params.resonance) {
            return Err("filter.resonance must be within 0.5..10".into());
        }

        if !(0.0..=1.0).contains(&params.mix) {
            return Err("filter.mix must be within 0..1".into());
        }

        let log_cutoff = libm::logf(params.cutoff_hz);

        Ok(Self {
            mode: params.mode,
            left: Svf::new(params.cutoff_hz, params.resonance),
            right: Svf::new(params.cutoff_hz, params.resonance),
            log_cutoff,
            log_target: log_cutoff,
            resonance: params.resonance,
            mix: params.mix,
            mix_target: params.mix,
            base: (log_cutoff, params.resonance, params.mix),
            glide: 1.0 - libm::expf(-1.0 / (GLIDE_MS * 0.001 * sample_rate)),
        })
    }

    #[inline(always)]
    fn pick(mode: ChannelFilterMode, outputs: (f32, f32, f32)) -> f32 {
        match mode {
            ChannelFilterMode::Lowpass => outputs.0,
            ChannelFilterMode::Bandpass => outputs.1,
            ChannelFilterMode::Highpass => outputs.2,
        }
    }
}

impl Effect for ChannelFilterEffect {
    fn render(&mut self, input: &[f32], output: &mut [f32], frames: usize, sample_rate: f32) {
        let ceiling = libm::logf((sample_rate * 0.45).min(20_000.0));

        for index in 0..frames {
            self.log_cutoff += (self.log_target - self.log_cutoff) * self.glide;
            self.mix += (self.mix_target - self.mix) * self.glide;

            let cutoff = libm::expf(self.log_cutoff.min(ceiling));

            self.left.set_cutoff(cutoff);
            self.right.set_cutoff(cutoff);

            let dry_left = input[index * 2];
            let dry_right = input[index * 2 + 1];
            let wet_left = Self::pick(self.mode, self.left.next_outputs(sample_rate, dry_left));
            let wet_right = Self::pick(self.mode, self.right.next_outputs(sample_rate, dry_right));

            output[index * 2] = dry_left + (wet_left - dry_left) * self.mix;
            output[index * 2 + 1] = dry_right + (wet_right - dry_right) * self.mix;
        }
    }

    fn reset(&mut self) {
        self.left.reset();
        self.right.reset();
        self.log_cutoff = self.log_target;
        self.mix = self.mix_target;
    }

    fn adopt(&mut self, next: &mut dyn Effect) -> bool {
        let Some(next) = next.as_any_mut().and_then(|any| any.downcast_mut::<Self>()) else {
            return false;
        };

        if next.mode != self.mode {
            return false;
        }

        self.log_target = next.log_target;
        self.base = next.base;
        self.resonance = next.resonance;
        self.left.set_resonance(next.resonance);
        self.right.set_resonance(next.resonance);
        self.mix_target = next.mix_target;

        true
    }

    fn as_any_mut(&mut self) -> Option<&mut dyn std::any::Any> {
        Some(self)
    }

    fn automation_reset(&mut self) {
        let (log_cutoff, resonance, mix) = self.base;

        self.log_target = log_cutoff;
        self.automate(AutomationParam::Resonance, resonance);
        self.mix_target = mix;
    }

    fn automate(&mut self, param: AutomationParam, value: f32) {
        match param {
            AutomationParam::CutoffHz => self.log_target = libm::logf(value.clamp(20.0, 20_000.0)),
            AutomationParam::Resonance => {
                self.resonance = value.clamp(0.5, 10.0);
                self.left.set_resonance(self.resonance);
                self.right.set_resonance(self.resonance);
            }
            AutomationParam::Mix => self.mix_target = value.clamp(0.0, 1.0),
            _ => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sine(hz: f32, frames: usize) -> Vec<f32> {
        (0..frames)
            .flat_map(|index| {
                let value = libm::sinf(core::f32::consts::TAU * hz * index as f32 / 48_000.0) * 0.5;

                [value, value]
            })
            .collect()
    }

    fn rms(signal: &[f32]) -> f32 {
        let tail = &signal[signal.len() / 2..];

        libm::sqrtf(tail.iter().map(|value| value * value).sum::<f32>() / tail.len() as f32)
    }

    fn run(effect: &mut ChannelFilterEffect, input: &[f32]) -> Vec<f32> {
        let mut output = vec![0.0; input.len()];

        for (chunk_in, chunk_out) in input.chunks(512).zip(output.chunks_mut(512)) {
            effect.render(chunk_in, chunk_out, chunk_in.len() / 2, 48_000.0);
        }

        output
    }

    #[test]
    fn lowpass_passes_lows_and_cuts_highs() {
        let params = ChannelFilterParams {
            cutoff_hz: 500.0,
            ..ChannelFilterParams::default()
        };
        let low = run(
            &mut ChannelFilterEffect::new(&params, 48_000.0).expect("valid"),
            &sine(100.0, 48_000),
        );
        let high = run(
            &mut ChannelFilterEffect::new(&params, 48_000.0).expect("valid"),
            &sine(8_000.0, 48_000),
        );

        assert!(rms(&low) > 0.3, "{}", rms(&low));
        assert!(rms(&high) < 0.02, "{}", rms(&high));
    }

    #[test]
    fn highpass_and_zero_mix_behave() {
        let highpass = ChannelFilterParams {
            mode: ChannelFilterMode::Highpass,
            cutoff_hz: 2_000.0,
            ..ChannelFilterParams::default()
        };
        let low = run(
            &mut ChannelFilterEffect::new(&highpass, 48_000.0).expect("valid"),
            &sine(100.0, 48_000),
        );

        assert!(rms(&low) < 0.01);

        let dry = ChannelFilterParams {
            mix: 0.0,
            ..highpass
        };
        let input = sine(100.0, 4_800);

        assert_eq!(
            run(
                &mut ChannelFilterEffect::new(&dry, 48_000.0).expect("valid"),
                &input
            ),
            input
        );
    }

    #[test]
    fn automation_sweeps_the_cutoff_open() {
        let closed = ChannelFilterParams {
            cutoff_hz: 200.0,
            ..ChannelFilterParams::default()
        };
        let mut effect = ChannelFilterEffect::new(&closed, 48_000.0).expect("valid");
        let input = sine(4_000.0, 24_000);

        assert!(rms(&run(&mut effect, &input)) < 0.02);

        effect.automate(AutomationParam::CutoffHz, 16_000.0);

        assert!(rms(&run(&mut effect, &input)) > 0.3);
    }

    #[test]
    fn rejects_out_of_range_params() {
        let params = ChannelFilterParams {
            resonance: 20.0,
            ..ChannelFilterParams::default()
        };

        assert!(ChannelFilterEffect::new(&params, 48_000.0).is_err());
    }
}

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::dsp::flush_denormal;
use crate::plan::AutomationParam;
use crate::traits::Effect;

pub const CHORUS: &str = "chorus";

const BASE_DELAY_MS: f32 = 15.0;
const MAX_DEPTH_MS: f32 = 20.0;
const MAX_VOICES: u32 = 4;
const HEADROOM_FRAMES: usize = 4;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct ChorusParams {
    pub voices: u32,
    pub rate_hz: f32,
    pub depth_ms: f32,
    pub spread: f32,
    pub mix: f32,
}

impl Default for ChorusParams {
    fn default() -> Self {
        Self {
            voices: 3,
            rate_hz: 0.6,
            depth_ms: 6.0,
            spread: 0.8,
            mix: 0.35,
        }
    }
}

pub(crate) struct ChorusEffect {
    left: Vec<f32>,
    right: Vec<f32>,
    write: usize,
    phase: f32,
    increment: f32,
    base_delay: f32,
    depth: f32,
    spread: f32,
    voice_gain: f32,
    voices: u32,
    mix: f32,
    base: (f32, f32),
    sample_rate: f32,
}

impl ChorusEffect {
    pub(crate) fn new(params: &ChorusParams, sample_rate: f32) -> Result<Self, String> {
        if !(2..=MAX_VOICES).contains(&params.voices) {
            return Err(format!("chorus.voices must be within 2..{MAX_VOICES}"));
        }

        if !(0.05..=8.0).contains(&params.rate_hz) || !params.rate_hz.is_finite() {
            return Err("chorus.rateHz must be within 0.05..8".into());
        }

        if !(0.0..=MAX_DEPTH_MS).contains(&params.depth_ms) || !params.depth_ms.is_finite() {
            return Err(format!("chorus.depthMs must be within 0..{MAX_DEPTH_MS}"));
        }

        if !(0.0..=1.0).contains(&params.spread) || !params.spread.is_finite() {
            return Err("chorus.spread must be within 0..1".into());
        }

        if !(0.0..=1.0).contains(&params.mix) || !params.mix.is_finite() {
            return Err("chorus.mix must be within 0..1".into());
        }

        let longest = (BASE_DELAY_MS + MAX_DEPTH_MS) * 0.001 * sample_rate;
        let length = longest.ceil() as usize + HEADROOM_FRAMES;

        Ok(Self {
            left: vec![0.0; length],
            right: vec![0.0; length],
            write: 0,
            phase: 0.0,
            increment: params.rate_hz / sample_rate,
            base_delay: BASE_DELAY_MS * 0.001 * sample_rate,
            depth: params.depth_ms * 0.001 * sample_rate,
            spread: params.spread,
            voice_gain: 1.0 / params.voices as f32,
            voices: params.voices,
            mix: params.mix,
            base: (params.depth_ms * 0.001 * sample_rate, params.mix),
            sample_rate,
        })
    }

    #[inline(always)]
    fn read(buffer: &[f32], write: usize, delay: f32) -> f32 {
        let length = buffer.len() as f32;
        let mut position = write as f32 + length - delay;

        if position >= length {
            position -= length;
        }

        let index = position as usize;
        let next = if index + 1 >= buffer.len() {
            0
        } else {
            index + 1
        };
        let fraction = position - index as f32;

        buffer[index] + (buffer[next] - buffer[index]) * fraction
    }
}

impl Effect for ChorusEffect {
    fn render(&mut self, input: &[f32], output: &mut [f32], frames: usize, _sample_rate: f32) {
        for index in 0..frames {
            let dry_left = input[index * 2];
            let dry_right = input[index * 2 + 1];

            self.left[self.write] = flush_denormal(dry_left);
            self.right[self.write] = flush_denormal(dry_right);

            let mut wet_left = 0.0f32;
            let mut wet_right = 0.0f32;

            for voice in 0..self.voices {
                let offset = voice as f32 / self.voices as f32;
                let lfo_left = libm::sinf(core::f32::consts::TAU * (self.phase + offset));
                let lfo_right =
                    libm::sinf(core::f32::consts::TAU * (self.phase + offset + self.spread * 0.5));
                let delay_left = self.base_delay + self.depth * (0.5 + 0.5 * lfo_left);
                let delay_right = self.base_delay + self.depth * (0.5 + 0.5 * lfo_right);

                wet_left += ChorusEffect::read(&self.left, self.write, delay_left);
                wet_right += ChorusEffect::read(&self.right, self.write, delay_right);
            }

            wet_left *= self.voice_gain;
            wet_right *= self.voice_gain;
            output[index * 2] = dry_left + (wet_left - dry_left) * self.mix;
            output[index * 2 + 1] = dry_right + (wet_right - dry_right) * self.mix;

            self.write += 1;

            if self.write >= self.left.len() {
                self.write = 0;
            }

            self.phase += self.increment;

            if self.phase >= 1.0 {
                self.phase -= 1.0;
            }
        }
    }

    fn reset(&mut self) {
        self.left.fill(0.0);
        self.right.fill(0.0);
        self.write = 0;
        self.phase = 0.0;
    }

    fn automation_reset(&mut self) {
        (self.depth, self.mix) = self.base;
    }

    fn automate(&mut self, param: AutomationParam, value: f32) {
        match param {
            AutomationParam::Depth => {
                self.depth = value.clamp(0.0, MAX_DEPTH_MS) * 0.001 * self.sample_rate
            }
            AutomationParam::Mix => self.mix = value.clamp(0.0, 1.0),
            _ => {}
        }
    }
}

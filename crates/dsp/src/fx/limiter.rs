use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::dsp::gain_from_db;
use crate::dsp::oversample::{build_phases, OVERSAMPLE, PEAK_CENTER_TAP, PHASE_TAPS};
use crate::traits::Effect;

pub const LIMITER: &str = "limiter";

pub const TRUE_PEAK_MARGIN_DB: f32 = 0.3;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct LimiterParams {
    pub ceiling_db: f32,
    pub release_ms: f32,
    pub lookahead_ms: f32,
}

impl Default for LimiterParams {
    fn default() -> Self {
        Self {
            ceiling_db: -1.0,
            release_ms: 120.0,
            lookahead_ms: 3.0,
        }
    }
}

pub(crate) struct LimiterEffect {
    delay_left: Vec<f32>,
    delay_right: Vec<f32>,
    index: usize,
    gain: f32,
    release_coeff: f32,
    ceiling: f32,
    phases: [[f32; PHASE_TAPS]; OVERSAMPLE],
    history_left: [f32; PHASE_TAPS],
    history_right: [f32; PHASE_TAPS],
    window_frames: Vec<u64>,
    window_values: Vec<f32>,
    window_head: usize,
    window_tail: usize,
    frame: u64,
}

impl LimiterEffect {
    pub(crate) fn new(params: &LimiterParams, sample_rate: f32) -> Result<Self, String> {
        if !(-12.0..=0.0).contains(&params.ceiling_db) || !params.ceiling_db.is_finite() {
            return Err("limiter.ceilingDb must be within -12..0".into());
        }

        if !(5.0..=2_000.0).contains(&params.release_ms) || !params.release_ms.is_finite() {
            return Err("limiter.releaseMs must be within 5..2000".into());
        }

        if !(0.5..=10.0).contains(&params.lookahead_ms) || !params.lookahead_ms.is_finite() {
            return Err("limiter.lookaheadMs must be within 0.5..10".into());
        }

        let lookahead = ((params.lookahead_ms * 0.001 * sample_rate).round() as usize).max(1);
        let release_coeff = 1.0 - libm::expf(-1.0 / (params.release_ms * 0.001 * sample_rate));
        let ceiling = gain_from_db(params.ceiling_db - TRUE_PEAK_MARGIN_DB);

        Ok(Self {
            delay_left: vec![0.0; lookahead],
            delay_right: vec![0.0; lookahead],
            index: 0,
            gain: 1.0,
            release_coeff,
            ceiling,
            phases: build_phases(),
            history_left: [0.0; PHASE_TAPS],
            history_right: [0.0; PHASE_TAPS],
            window_frames: vec![0; lookahead + 1],
            window_values: vec![0.0; lookahead + 1],
            window_head: 0,
            window_tail: 0,
            frame: 0,
        })
    }

    #[inline(always)]
    fn required_gain(&mut self, left: f32, right: f32) -> f32 {
        for tap in (1..PHASE_TAPS).rev() {
            self.history_left[tap] = self.history_left[tap - 1];
            self.history_right[tap] = self.history_right[tap - 1];
        }

        self.history_left[0] = left;
        self.history_right[0] = right;

        let mut peak = 0.0f32;

        for phase in &self.phases {
            let mut left_value = 0.0f32;
            let mut right_value = 0.0f32;

            for (tap, coefficient) in phase.iter().enumerate() {
                left_value += self.history_left[tap] * coefficient;
                right_value += self.history_right[tap] * coefficient;
            }

            peak = peak.max(left_value.abs()).max(right_value.abs());
        }

        if peak <= self.ceiling {
            return 1.0;
        }

        self.ceiling / peak
    }

    #[inline(always)]
    fn window_minimum(&mut self, required: f32) -> f32 {
        let capacity = self.window_values.len();

        while self.window_tail != self.window_head {
            let back = (self.window_tail + capacity - 1) % capacity;

            if self.window_values[back] >= required {
                self.window_tail = back;
            } else {
                break;
            }
        }

        self.window_values[self.window_tail] = required;
        self.window_frames[self.window_tail] = self.frame;
        self.window_tail = (self.window_tail + 1) % capacity;

        // A requirement at frame m leaves the delay at m + lookahead - PEAK_CENTER_TAP; expire it only after that.
        let expire = self
            .frame
            .saturating_sub(self.delay_left.len() as u64 - PEAK_CENTER_TAP as u64);

        while self.window_head != self.window_tail && self.window_frames[self.window_head] < expire
        {
            self.window_head = (self.window_head + 1) % capacity;
        }

        self.window_values[self.window_head]
    }

    fn latency_frames(&self) -> u32 {
        self.delay_left.len() as u32
    }
}

impl Effect for LimiterEffect {
    fn render(&mut self, input: &[f32], output: &mut [f32], frames: usize, _sample_rate: f32) {
        for index in 0..frames {
            let dry_left = input[index * 2];
            let dry_right = input[index * 2 + 1];
            let required = self.required_gain(dry_left, dry_right);
            let window_min = self.window_minimum(required);

            if window_min <= self.gain {
                self.gain = window_min;
            } else {
                self.gain += (required - self.gain) * self.release_coeff;
                self.gain = self.gain.min(window_min);
            }

            let delayed_left = self.delay_left[self.index];
            let delayed_right = self.delay_right[self.index];

            self.delay_left[self.index] = dry_left;
            self.delay_right[self.index] = dry_right;
            self.index += 1;
            self.frame += 1;

            if self.index >= self.delay_left.len() {
                self.index = 0;
            }

            output[index * 2] = delayed_left * self.gain;
            output[index * 2 + 1] = delayed_right * self.gain;
        }
    }

    fn reset(&mut self) {
        self.delay_left.fill(0.0);
        self.delay_right.fill(0.0);
        self.index = 0;
        self.gain = 1.0;
        self.window_head = 0;
        self.window_tail = 0;
        self.frame = 0;
        self.history_left = [0.0; PHASE_TAPS];
        self.history_right = [0.0; PHASE_TAPS];
    }

    fn latency_frames(&self) -> u32 {
        LimiterEffect::latency_frames(self)
    }

    fn adopt(&mut self, next: &mut dyn Effect) -> bool {
        let Some(next) = next.as_any_mut().and_then(|any| any.downcast_mut::<Self>()) else {
            return false;
        };

        if next.delay_left.len() != self.delay_left.len() {
            return false;
        }

        self.ceiling = next.ceiling;
        self.release_coeff = next.release_coeff;

        true
    }

    fn take_state(&mut self, playing: &mut dyn Effect) -> bool {
        let Some(playing) = playing
            .as_any_mut()
            .and_then(|any| any.downcast_mut::<Self>())
        else {
            return false;
        };

        if playing.delay_left.len() != self.delay_left.len()
            || playing.window_frames.len() != self.window_frames.len()
        {
            return false;
        }

        self.delay_left.copy_from_slice(&playing.delay_left);
        self.delay_right.copy_from_slice(&playing.delay_right);
        self.window_frames.copy_from_slice(&playing.window_frames);
        self.window_values.copy_from_slice(&playing.window_values);
        self.index = playing.index;
        self.gain = playing.gain;
        self.history_left = playing.history_left;
        self.history_right = playing.history_right;
        self.window_head = playing.window_head;
        self.window_tail = playing.window_tail;
        self.frame = playing.frame;

        true
    }

    fn as_any_mut(&mut self) -> Option<&mut dyn std::any::Any> {
        Some(self)
    }
}

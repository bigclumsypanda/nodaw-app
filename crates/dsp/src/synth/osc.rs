use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::dsp::Noise;

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub enum OscWaveform {
    Saw,
    Pulse,
    Triangle,
    Sine,
    Noise,
}

const MIN_FREQUENCY: f32 = 1.0;

pub(crate) struct PolyBlepOsc {
    phase: f64,
    increment: f64,
    sample_rate: f32,
    waveform: OscWaveform,
    pulse_width: f32,
    integrator: f32,
    noise: Noise,
}

impl PolyBlepOsc {
    pub(crate) fn new(sample_rate: f32, waveform: OscWaveform, seed: u64) -> Self {
        Self {
            phase: 0.0,
            increment: 0.0,
            sample_rate,
            waveform,
            pulse_width: 0.5,
            integrator: 0.0,
            noise: Noise::new(seed),
        }
    }

    pub(crate) fn set_pulse_width(&mut self, width: f32) {
        self.pulse_width = width.clamp(0.05, 0.95);
    }

    pub(crate) fn reset(&mut self) {
        self.phase = 0.0;
        self.integrator = 0.0;
    }

    #[inline(always)]
    pub(crate) fn set_frequency(&mut self, hz: f32) {
        let limit = self.sample_rate * 0.45;
        let clamped = hz.clamp(MIN_FREQUENCY, limit.max(MIN_FREQUENCY));

        self.increment = (clamped / self.sample_rate) as f64;
    }

    #[inline(always)]
    pub(crate) fn next(&mut self) -> f32 {
        let increment = self.increment;

        if increment <= 0.0 {
            return 0.0;
        }

        let phase = self.phase;
        let value = match self.waveform {
            OscWaveform::Sine => libm::sin(phase * core::f64::consts::TAU) as f32,
            OscWaveform::Noise => self.noise.next_f32(),
            OscWaveform::Saw => {
                let naive = 2.0 * phase - 1.0;

                (naive - poly_blep(phase, increment)) as f32
            }
            OscWaveform::Pulse => {
                let width = self.pulse_width as f64;
                let naive = if phase < width { 1.0 } else { -1.0 };
                let shifted = (phase + 1.0 - width) % 1.0;
                let value = naive + poly_blep(phase, increment) - poly_blep(shifted, increment);

                value as f32
            }
            OscWaveform::Triangle => {
                let width = self.pulse_width as f64;
                let naive = if phase < width { 1.0 } else { -1.0 };
                let shifted = (phase + 1.0 - width) % 1.0;
                let square = naive + poly_blep(phase, increment) - poly_blep(shifted, increment);
                let leak = 1.0 - increment;

                self.integrator = (self.integrator as f64 * leak + 4.0 * increment * square) as f32;
                self.integrator.clamp(-1.5, 1.5)
            }
        };

        self.phase += increment;

        if self.phase >= 1.0 {
            self.phase -= 1.0;
        }

        value
    }
}

#[inline(always)]
fn poly_blep(phase: f64, increment: f64) -> f64 {
    if phase < increment {
        let t = phase / increment;

        return t + t - t * t - 1.0;
    }

    if phase > 1.0 - increment {
        let t = (phase - 1.0) / increment;

        return t * t + t + t + 1.0;
    }

    0.0
}

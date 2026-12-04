use crate::dsp::flush_denormal;

#[derive(Clone, Debug)]
pub struct Oscillator {
    phase: f64,
    increment: f64,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Waveform {
    Sine,
    Triangle,
    Saw,
}

impl Oscillator {
    pub fn new(sample_rate: f32, frequency: f32) -> Self {
        Self {
            phase: 0.0,
            increment: Oscillator::increment(sample_rate, frequency),
        }
    }

    pub fn set_frequency(&mut self, sample_rate: f32, frequency: f32) {
        self.increment = Oscillator::increment(sample_rate, frequency);
    }

    pub fn reset(&mut self) {
        self.phase = 0.0;
    }

    #[inline(always)]
    pub fn next(&mut self, waveform: Waveform) -> f32 {
        let ramp = (self.phase * 2.0 - 1.0) as f32;
        let value = match waveform {
            Waveform::Sine => libm::sinf((self.phase * core::f64::consts::TAU) as f32),
            Waveform::Triangle => 2.0 * ramp.abs() - 1.0,
            Waveform::Saw => ramp,
        };

        self.advance();

        flush_denormal(value)
    }

    #[inline(always)]
    fn advance(&mut self) {
        self.phase += self.increment;

        if self.phase >= 1.0 {
            self.phase -= 1.0;
        }
    }

    fn increment(sample_rate: f32, frequency: f32) -> f64 {
        let frequency = frequency.clamp(1.0, sample_rate * 0.45);

        (frequency / sample_rate) as f64
    }
}

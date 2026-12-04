// Deterministic: only `libm`, no std float intrinsics; state follows the sample stream, never the block cuts.

pub mod biquad;
pub mod convolution;
pub mod delay;
pub mod envelope;
pub mod fft;
pub mod filter;
pub mod glide;
pub mod noise;
pub mod oscillator;
pub mod oversample;
pub mod performance;
pub mod rational;
pub mod smoothing;
pub mod varispeed;

pub use biquad::Biquad;
pub use delay::DelayLine;
pub use envelope::Adsr;
pub use filter::Svf;
pub use noise::Noise;
pub use oscillator::{Oscillator, Waveform};
pub use performance::PerformanceControls;
pub use smoothing::Smoothed;

#[inline(always)]
pub fn gain_from_db(db: f32) -> f32 {
    if db <= -120.0 {
        return 0.0;
    }

    libm::exp10f(db / 20.0)
}

#[inline(always)]
pub fn flush_denormal(value: f32) -> f32 {
    if value.abs() < 1.0e-30 {
        return 0.0;
    }

    value
}

use std::sync::Arc;

use rustfft::num_complex::Complex;
use rustfft::{Fft, FftPlanner};

pub const SAMPLE_RATE: usize = 48_000;
pub const WINDOW_SAMPLES: usize = 480_000;
pub const FRAMES: usize = WINDOW_SAMPLES / HOP + 1;
pub const MEL_BANDS: usize = 64;

const FFT_SIZE: usize = 1024;
const HOP: usize = 480;
const BINS: usize = FFT_SIZE / 2 + 1;
const MIN_HZ: f64 = 50.0;
const MAX_HZ: f64 = 14_000.0;
const FLOOR: f64 = 1e-10;

pub struct ClapMel {
    filters: Vec<[f64; BINS]>,
    window: Vec<f64>,
    fft: Arc<dyn Fft<f64>>,
}

impl Default for ClapMel {
    fn default() -> Self {
        Self::new()
    }
}

impl ClapMel {
    pub fn new() -> Self {
        let window = (0..FFT_SIZE)
            .map(|n| 0.5 - 0.5 * (2.0 * std::f64::consts::PI * n as f64 / FFT_SIZE as f64).cos())
            .collect();

        Self {
            filters: slaney_filters(),
            window,
            fft: FftPlanner::new().plan_fft_forward(FFT_SIZE),
        }
    }

    pub fn window(&self, audio: &[f32]) -> Vec<f32> {
        let padded = repeat_pad(audio);
        let mut features = Vec::with_capacity(FRAMES * MEL_BANDS);
        let mut buffer = vec![Complex::new(0.0, 0.0); FFT_SIZE];
        let mut power = [0.0f64; BINS];

        for frame in 0..FRAMES {
            let centre = (frame * HOP) as isize;

            for (index, slot) in buffer.iter_mut().enumerate() {
                let position = centre + index as isize - (FFT_SIZE / 2) as isize;

                *slot = Complex::new(reflect(&padded, position) * self.window[index], 0.0);
            }

            self.fft.process(&mut buffer);

            for (bin, value) in power.iter_mut().enumerate() {
                *value = buffer[bin].norm_sqr();
            }

            for filter in &self.filters {
                let energy: f64 = filter
                    .iter()
                    .zip(power.iter())
                    .map(|(weight, value)| weight * value)
                    .sum();

                features.push((10.0 * energy.max(FLOOR).log10()) as f32);
            }
        }

        features
    }
}

fn repeat_pad(audio: &[f32]) -> Vec<f64> {
    let mut padded: Vec<f64> = Vec::with_capacity(WINDOW_SAMPLES);

    if audio.is_empty() {
        padded.resize(WINDOW_SAMPLES, 0.0);

        return padded;
    }

    let source = &audio[..audio.len().min(WINDOW_SAMPLES)];
    let repeats = WINDOW_SAMPLES / source.len();

    for _ in 0..repeats {
        padded.extend(source.iter().map(|&sample| sample as f64));
    }

    padded.resize(WINDOW_SAMPLES, 0.0);

    padded
}

fn reflect(signal: &[f64], position: isize) -> f64 {
    let last = signal.len() as isize - 1;
    let mut index = position;

    if index < 0 {
        index = -index;
    }

    if index > last {
        index = 2 * last - index;
    }

    signal[index.clamp(0, last) as usize]
}

fn hertz_to_mel(hertz: f64) -> f64 {
    let log_step = 27.0 / 6.4f64.ln();

    if hertz >= 1000.0 {
        return 15.0 + (hertz / 1000.0).ln() * log_step;
    }

    3.0 * hertz / 200.0
}

fn mel_to_hertz(mel: f64) -> f64 {
    let log_step = 6.4f64.ln() / 27.0;

    if mel >= 15.0 {
        return 1000.0 * (log_step * (mel - 15.0)).exp();
    }

    200.0 * mel / 3.0
}

fn slaney_filters() -> Vec<[f64; BINS]> {
    let low = hertz_to_mel(MIN_HZ);
    let high = hertz_to_mel(MAX_HZ);
    let edges: Vec<f64> = (0..MEL_BANDS + 2)
        .map(|index| mel_to_hertz(low + (high - low) * index as f64 / (MEL_BANDS + 1) as f64))
        .collect();
    let nyquist = (SAMPLE_RATE / 2) as f64;

    (0..MEL_BANDS)
        .map(|band| {
            let mut filter = [0.0f64; BINS];
            let norm = 2.0 / (edges[band + 2] - edges[band]);

            for (bin, weight) in filter.iter_mut().enumerate() {
                let hertz = nyquist * bin as f64 / (BINS - 1) as f64;
                let down = (hertz - edges[band]) / (edges[band + 1] - edges[band]);
                let up = (edges[band + 2] - hertz) / (edges[band + 2] - edges[band + 1]);

                *weight = down.min(up).max(0.0) * norm;
            }

            filter
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_the_hugging_face_extractor() {
        let audio: Vec<f32> = (0..96_000)
            .map(|index| {
                let time = index as f64 / SAMPLE_RATE as f64;
                let sweep =
                    (2.0 * std::f64::consts::PI * (100.0 * time + 2000.0 * time * time)).sin();
                let tone = (2.0 * std::f64::consts::PI * 440.0 * time).sin();

                (0.3 * sweep + 0.2 * tone) as f32
            })
            .collect();
        let features = ClapMel::new().window(&audio);
        let at = |frame: usize, band: usize| features[frame * MEL_BANDS + band];

        assert_eq!(features.len(), FRAMES * MEL_BANDS);

        for (frame, band, expected) in REFERENCE {
            let actual = at(*frame, *band);

            assert!(
                (actual - expected).abs() < 0.01,
                "frame {frame} band {band}: {actual} vs {expected}"
            );
        }
    }

    const REFERENCE: &[(usize, usize, f32)] = &[
        (0, 0, 14.6791),
        (0, 20, -13.7910),
        (10, 5, 9.1835),
        (100, 10, -29.1512),
        (150, 30, -83.7400),
        (199, 63, -71.0423),
        (200, 12, -19.8238),
        (250, 40, -85.0277),
        (500, 8, -3.8326),
        (999, 50, -59.4888),
        (1000, 0, 0.9425),
        (1000, 63, -30.3876),
        (37, 22, -26.1654),
        (420, 17, -2.8336),
        (777, 33, -94.1222),
    ];
}

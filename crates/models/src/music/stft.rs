use std::sync::Arc;

use rustfft::num_complex::Complex32;
use rustfft::{Fft, FftPlanner};

#[derive(Debug, Clone)]
pub struct Spectrogram {
    pub frames: usize,
    pub bins: usize,
    pub data: Vec<Complex32>,
}

impl Spectrogram {
    pub fn zeros(frames: usize, bins: usize) -> Self {
        Self {
            frames,
            bins,
            data: vec![Complex32::new(0.0, 0.0); frames * bins],
        }
    }

    pub fn frame(&self, frame: usize) -> &[Complex32] {
        &self.data[frame * self.bins..(frame + 1) * self.bins]
    }

    pub fn frame_mut(&mut self, frame: usize) -> &mut [Complex32] {
        &mut self.data[frame * self.bins..(frame + 1) * self.bins]
    }
}

pub struct Stft {
    n_fft: usize,
    hop: usize,
    normalized: bool,
    window: Vec<f32>,
    forward: Arc<dyn Fft<f32>>,
    inverse: Arc<dyn Fft<f32>>,
}

impl Stft {
    pub fn hann(n_fft: usize, hop: usize, normalized: bool) -> Self {
        let mut planner = FftPlanner::new();

        Self {
            n_fft,
            hop,
            normalized,
            window: periodic_hann(n_fft),
            forward: planner.plan_fft_forward(n_fft),
            inverse: planner.plan_fft_inverse(n_fft),
        }
    }

    pub fn bins(&self) -> usize {
        self.n_fft / 2 + 1
    }

    pub fn frames_for(&self, length: usize) -> usize {
        1 + length / self.hop
    }

    pub fn forward(&self, signal: &[f32]) -> Spectrogram {
        let half = self.n_fft / 2;
        let frames = self.frames_for(signal.len());
        let bins = self.bins();
        let scale = if self.normalized {
            1.0 / (self.n_fft as f32).sqrt()
        } else {
            1.0
        };
        let mut out = Spectrogram::zeros(frames, bins);
        let mut buffer = vec![Complex32::new(0.0, 0.0); self.n_fft];

        for frame in 0..frames {
            let start = (frame * self.hop) as isize - half as isize;

            for (index, slot) in buffer.iter_mut().enumerate() {
                let sample = reflect(signal, start + index as isize);

                *slot = Complex32::new(sample * self.window[index], 0.0);
            }

            self.forward.process(&mut buffer);

            for (value, bin) in out.frame_mut(frame).iter_mut().zip(buffer.iter()) {
                *value = bin * scale;
            }
        }

        out
    }

    pub fn inverse(&self, spectrum: &Spectrogram, length: usize) -> Vec<f32> {
        let half = self.n_fft / 2;
        let total = self.n_fft + self.hop * spectrum.frames.saturating_sub(1);
        let scale = if self.normalized {
            (self.n_fft as f32).sqrt() / self.n_fft as f32
        } else {
            1.0 / self.n_fft as f32
        };
        let mut sum = vec![0.0f32; total];
        let mut envelope = vec![0.0f32; total];
        let mut buffer = vec![Complex32::new(0.0, 0.0); self.n_fft];

        for frame in 0..spectrum.frames {
            let bins = spectrum.frame(frame);

            buffer[..bins.len()].copy_from_slice(bins);

            for index in bins.len()..self.n_fft {
                buffer[index] = bins[self.n_fft - index].conj();
            }

            buffer[0].im = 0.0;

            if self.n_fft.is_multiple_of(2) {
                buffer[half].im = 0.0;
            }

            self.inverse.process(&mut buffer);

            let offset = frame * self.hop;

            for (index, value) in buffer.iter().enumerate() {
                let window = self.window[index];

                sum[offset + index] += value.re * scale * window;
                envelope[offset + index] += window * window;
            }
        }

        (0..length)
            .map(|index| {
                let position = index + half;

                match (sum.get(position), envelope.get(position)) {
                    (Some(value), Some(weight)) if *weight > 1e-11 => value / weight,
                    (Some(value), Some(_)) => *value,
                    _ => 0.0,
                }
            })
            .collect()
    }
}

pub fn periodic_hann(length: usize) -> Vec<f32> {
    (0..length)
        .map(|n| {
            let phase = 2.0 * std::f64::consts::PI * n as f64 / length as f64;

            (0.5 - 0.5 * phase.cos()) as f32
        })
        .collect()
}

pub fn reflect(signal: &[f32], position: isize) -> f32 {
    if signal.is_empty() {
        return 0.0;
    }

    if signal.len() == 1 {
        return signal[0];
    }

    let period = 2 * (signal.len() as isize - 1);
    let mut index = position.rem_euclid(period);

    if index >= signal.len() as isize {
        index = period - index;
    }

    signal[index as usize]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn inverse_restores_the_signal() {
        let stft = Stft::hann(1024, 256, true);
        let signal: Vec<f32> = (0..9000)
            .map(|n| (n as f32 * 0.031).sin() * 0.5 + (n as f32 * 0.17).cos() * 0.2)
            .collect();
        let restored = stft.inverse(&stft.forward(&signal), signal.len());
        let error = signal
            .iter()
            .zip(&restored)
            .map(|(left, right)| (left - right).abs())
            .fold(0.0f32, f32::max);

        assert!(error < 2e-5, "round trip error {error}");
    }

    #[test]
    fn a_sine_lands_in_its_bin_with_torch_scaling() {
        let stft = Stft::hann(512, 128, false);
        let bin = 32;
        let signal: Vec<f32> = (0..4096)
            .map(|n| (2.0 * std::f32::consts::PI * bin as f32 * n as f32 / 512.0).cos())
            .collect();
        let spectrum = stft.forward(&signal);
        let middle = spectrum.frame(spectrum.frames / 2);

        assert!((middle[bin].norm() - 128.0).abs() < 0.5);
        assert!(middle[bin + 4].norm() < 1e-2);
    }

    #[test]
    fn reflect_padding_mirrors_without_repeating_the_edge() {
        let signal = [1.0, 2.0, 3.0, 4.0];

        assert_eq!(reflect(&signal, -1), 2.0);
        assert_eq!(reflect(&signal, -3), 4.0);
        assert_eq!(reflect(&signal, 4), 3.0);
        assert_eq!(reflect(&signal, 6), 1.0);
    }
}

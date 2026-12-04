use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};

use nodaw_dsp::dsp::fft::Fft;
use nodaw_dsp::engine::spectrum::{SpectrumTap, SPECTRUM_TAP_FRAMES};
use nodaw_dsp::plan::INTERNAL_SAMPLE_RATE;

const FFT_FRAMES: usize = 2048;
pub const SPECTRUM_BANDS: usize = 64;
const LOWEST_HZ: f32 = 20.0;
const HIGHEST_HZ: f32 = 20_000.0;
const FLOOR_DB: f32 = -120.0;
const NO_TARGET: u32 = u32::MAX;

#[derive(Clone, Debug, PartialEq, serde::Serialize)]
pub struct SpectrumSnapshot {
    pub pre: Vec<f32>,
    pub post: Vec<f32>,
}

pub struct SpectrumRing {
    target: AtomicU32,
    pre: [AtomicU32; FFT_FRAMES],
    post: [AtomicU32; FFT_FRAMES],
    copied: AtomicU64,
}

impl SpectrumRing {
    pub fn new() -> Self {
        Self {
            target: AtomicU32::new(NO_TARGET),
            pre: [const { AtomicU32::new(0) }; FFT_FRAMES],
            post: [const { AtomicU32::new(0) }; FFT_FRAMES],
            copied: AtomicU64::new(u64::MAX),
        }
    }

    pub fn set_target(&self, target: Option<(u16, u16)>) {
        let packed = target.map_or(NO_TARGET, |(track, slot)| {
            (u32::from(track) << 16) | u32::from(slot)
        });

        self.target.store(packed, Ordering::Relaxed);
        self.copied.store(u64::MAX, Ordering::Relaxed);
    }

    pub fn target(&self) -> Option<(u16, u16)> {
        let packed = self.target.load(Ordering::Relaxed);

        (packed != NO_TARGET).then_some(((packed >> 16) as u16, (packed & 0xffff) as u16))
    }

    pub fn store(&self, tap: &SpectrumTap) {
        let fresh = tap.target().is_some() && tap.target() == self.target() && tap.written() > 0;

        if !fresh || self.copied.load(Ordering::Relaxed) == tap.written() {
            return;
        }

        let start = tap.write() + SPECTRUM_TAP_FRAMES - FFT_FRAMES;

        for index in 0..FFT_FRAMES {
            let at = (start + index) % SPECTRUM_TAP_FRAMES;

            self.pre[index].store(tap.pre()[at].to_bits(), Ordering::Relaxed);
            self.post[index].store(tap.post()[at].to_bits(), Ordering::Relaxed);
        }

        self.copied.store(tap.written(), Ordering::Relaxed);
    }

    fn has_frames(&self) -> bool {
        self.target().is_some() && self.copied.load(Ordering::Relaxed) != u64::MAX
    }

    fn read(frames: &[AtomicU32; FFT_FRAMES], into: &mut [f32]) {
        for (value, frame) in into.iter_mut().zip(frames) {
            *value = f32::from_bits(frame.load(Ordering::Relaxed));
        }
    }
}

pub struct SpectrumAnalyzer {
    fft: Fft,
    window: Vec<f32>,
    samples: Vec<f32>,
    re: Vec<f32>,
    im: Vec<f32>,
    bands: Vec<(usize, usize)>,
}

impl SpectrumAnalyzer {
    pub fn new() -> Self {
        let window = (0..FFT_FRAMES)
            .map(|index| {
                0.5 - 0.5 * (std::f32::consts::TAU * index as f32 / FFT_FRAMES as f32).cos()
            })
            .collect();
        let hz_per_bin = INTERNAL_SAMPLE_RATE as f32 / FFT_FRAMES as f32;
        let ratio = (HIGHEST_HZ / LOWEST_HZ).powf(1.0 / SPECTRUM_BANDS as f32);
        let bands = (0..SPECTRUM_BANDS)
            .map(|band| {
                let low = LOWEST_HZ * ratio.powi(band as i32);
                let first = ((low / hz_per_bin).round() as usize).max(1);
                let last = (((low * ratio) / hz_per_bin).round() as usize).max(first + 1) - 1;

                (first, last.min(FFT_FRAMES / 2))
            })
            .collect();

        Self {
            fft: Fft::new(FFT_FRAMES),
            window,
            samples: vec![0.0; FFT_FRAMES],
            re: vec![0.0; FFT_FRAMES],
            im: vec![0.0; FFT_FRAMES],
            bands,
        }
    }

    pub fn read(&mut self, ring: &SpectrumRing) -> Option<SpectrumSnapshot> {
        if !ring.has_frames() {
            return None;
        }

        SpectrumRing::read(&ring.pre, &mut self.samples);
        let pre = self.bands_of_samples();
        SpectrumRing::read(&ring.post, &mut self.samples);
        let post = self.bands_of_samples();

        Some(SpectrumSnapshot { pre, post })
    }

    fn bands_of_samples(&mut self) -> Vec<f32> {
        for index in 0..FFT_FRAMES {
            self.re[index] = self.samples[index] * self.window[index];
            self.im[index] = 0.0;
        }

        self.fft.forward(&mut self.re, &mut self.im);

        let full_scale = (FFT_FRAMES as f32 / 4.0).powi(2);

        self.bands
            .iter()
            .map(|&(first, last)| {
                let power = (first..=last)
                    .map(|bin| self.re[bin] * self.re[bin] + self.im[bin] * self.im[bin])
                    .fold(0.0f32, f32::max);

                (10.0 * (power / full_scale).max(1e-12).log10()).max(FLOOR_DB)
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tap_of(hz: f32, gain: f32) -> SpectrumTap {
        let mut tap = SpectrumTap::new();
        let frames = SPECTRUM_TAP_FRAMES;
        let input: Vec<f32> = (0..frames)
            .flat_map(|index| {
                let value =
                    (std::f32::consts::TAU * hz * index as f32 / INTERNAL_SAMPLE_RATE as f32).sin();

                [value, value]
            })
            .collect();
        let output: Vec<f32> = input.iter().map(|value| value * gain).collect();

        tap.set_target(Some((2, 1)));
        tap.push(&input, &output, frames);

        tap
    }

    #[test]
    fn a_sine_reads_at_its_level_in_its_band_and_the_insert_gain_shows_after_it() {
        let ring = SpectrumRing::new();
        let mut analyzer = SpectrumAnalyzer::new();

        ring.set_target(Some((2, 1)));
        assert_eq!(analyzer.read(&ring), None, "nothing before the first copy");

        ring.store(&tap_of(1_000.0, 0.5));

        let snapshot = analyzer.read(&ring).expect("frames");
        let (band, peak) =
            snapshot
                .pre
                .iter()
                .enumerate()
                .fold((0, f32::MIN), |best, (band, level)| {
                    if *level > best.1 {
                        (band, *level)
                    } else {
                        best
                    }
                });
        let centre =
            LOWEST_HZ * (HIGHEST_HZ / LOWEST_HZ).powf((band as f32 + 0.5) / SPECTRUM_BANDS as f32);

        assert!(
            (centre / 1_000.0).log2().abs() < 0.2,
            "the 1 kHz band, not {centre} Hz"
        );
        assert!(peak.abs() < 1.5, "a full-scale sine near 0 dB: {peak}");
        assert!(
            (snapshot.post[band] - (peak - 6.02)).abs() < 0.1,
            "half the gain is 6 dB less"
        );
        assert!(snapshot.pre[2] < -60.0, "no energy far below the tone");
    }

    #[test]
    fn another_target_ignores_the_old_taps_frames() {
        let ring = SpectrumRing::new();

        ring.set_target(Some((0, 0)));
        ring.store(&tap_of(1_000.0, 1.0));

        assert!(!ring.has_frames());
        assert_eq!(ring.target(), Some((0, 0)));
    }
}

use rustfft::num_complex::Complex32;
use rustfft::FftPlanner;
use serde::Serialize;
use ts_rs::TS;

use super::{loudness, spectrum};

pub const THIRD_OCTAVE_HZ: [f32; 30] = [
    25.0, 31.5, 40.0, 50.0, 63.0, 80.0, 100.0, 125.0, 160.0, 200.0, 250.0, 315.0, 400.0, 500.0,
    630.0, 800.0, 1_000.0, 1_250.0, 1_600.0, 2_000.0, 2_500.0, 3_150.0, 4_000.0, 5_000.0, 6_300.0,
    8_000.0, 10_000.0, 12_500.0, 16_000.0, 20_000.0,
];
const LTAS_FFT: usize = 8_192;
const LTAS_HOP: usize = 4_096;
pub const BAND_FLOOR_DB: f32 = -120.0;

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct StemMetrics {
    pub integrated_lufs: Option<f32>,
    pub short_term_max_lufs: Option<f32>,
    pub peak_db: Option<f32>,
    pub rms_db: Option<f32>,
    pub crest_db: Option<f32>,
    pub loudness_range_lu: Option<f32>,
    pub bands_db: Vec<f32>,
    pub centroid_hz: Option<f32>,
    pub width: f32,
    pub transients_per_second: f32,
}

pub fn measure(samples: &[f32], sample_rate: f32) -> StemMetrics {
    let loudness = loudness::measure_levels(samples, sample_rate);
    let rms_db = active_rms_db(samples);
    let peak_db = loudness::linear_to_db(loudness.sample_peak);
    let crest_db = match (peak_db, rms_db) {
        (Some(peak), Some(rms)) => Some(peak - rms),
        _ => None,
    };
    let spectrum = long_term_spectrum(samples, sample_rate);
    let seconds = (samples.len() / 2) as f32 / sample_rate;

    StemMetrics {
        integrated_lufs: loudness.integrated_lufs,
        short_term_max_lufs: loudness.short_term_max_lufs,
        peak_db,
        rms_db,
        crest_db,
        loudness_range_lu: loudness::loudness_range(samples, sample_rate),
        bands_db: spectrum.bands_db,
        centroid_hz: spectrum.centroid_hz,
        width: width(samples),
        transients_per_second: if seconds > 0.0 {
            spectrum::transients(samples).len() as f32 / seconds
        } else {
            0.0
        },
    }
}

fn active_rms_db(samples: &[f32]) -> Option<f32> {
    const WINDOW: usize = 2_400;
    const SILENCE: f32 = 1.0e-6;
    let mut sum = 0.0f64;
    let mut count = 0usize;

    for window in samples.chunks(WINDOW * 2) {
        let power = window
            .iter()
            .map(|sample| f64::from(*sample) * f64::from(*sample))
            .sum::<f64>()
            / window.len().max(1) as f64;

        if power > f64::from(SILENCE) {
            sum += power * window.len() as f64;
            count += window.len();
        }
    }

    (count > 0).then(|| 10.0 * libm::log10f((sum / count as f64) as f32))
}

fn width(samples: &[f32]) -> f32 {
    let (mut mid, mut side) = (0.0f64, 0.0f64);

    for frame in samples.chunks_exact(2) {
        let (left, right) = (f64::from(frame[0]), f64::from(frame[1]));

        mid += ((left + right) * 0.5).powi(2);
        side += ((left - right) * 0.5).powi(2);
    }

    if mid <= 0.0 {
        return 0.0;
    }

    (side / mid).min(1.0) as f32
}

struct LongTermSpectrum {
    bands_db: Vec<f32>,
    centroid_hz: Option<f32>,
}

fn long_term_spectrum(samples: &[f32], sample_rate: f32) -> LongTermSpectrum {
    let signal: Vec<f32> = samples
        .chunks_exact(2)
        .map(|frame| (frame[0] + frame[1]) * 0.5)
        .collect();
    let bins = LTAS_FFT / 2 + 1;
    let mut average = vec![0.0f64; bins];
    let mut frames = 0usize;
    let window: Vec<f32> = (0..LTAS_FFT)
        .map(|index| {
            0.5 - 0.5 * libm::cosf(2.0 * core::f32::consts::PI * index as f32 / LTAS_FFT as f32)
        })
        .collect();
    let fft = FftPlanner::<f32>::new().plan_fft_forward(LTAS_FFT);
    let mut buffer = vec![Complex32::new(0.0, 0.0); LTAS_FFT];
    let mut start = 0usize;

    while start + LTAS_FFT <= signal.len() {
        for (index, slot) in buffer.iter_mut().enumerate() {
            *slot = Complex32::new(signal[start + index] * window[index], 0.0);
        }

        fft.process(&mut buffer);

        for (bin, value) in average.iter_mut().enumerate() {
            *value += f64::from(buffer[bin].norm_sqr());
        }

        frames += 1;
        start += LTAS_HOP;
    }

    let normalization = f64::from((LTAS_FFT as f32 * 0.25).powi(2)) * frames.max(1) as f64;
    let hz_per_bin = sample_rate / LTAS_FFT as f32;
    let edge = libm::powf(2.0, 1.0 / 6.0);
    let mut weighted = 0.0f64;
    let mut total = 0.0f64;

    for (bin, power) in average.iter().enumerate() {
        weighted += bin as f64 * f64::from(hz_per_bin) * power;
        total += power;
    }

    let bands_db = THIRD_OCTAVE_HZ
        .iter()
        .map(|centre| {
            let (low, high) = (centre / edge, centre * edge);
            let energy: f64 = average
                .iter()
                .enumerate()
                .filter(|(bin, _)| {
                    let hz = *bin as f32 * hz_per_bin;

                    hz >= low && hz < high
                })
                .map(|(_, power)| power / normalization)
                .sum();

            if energy > 0.0 {
                (10.0 * libm::log10(energy) as f32).max(BAND_FLOOR_DB)
            } else {
                BAND_FLOOR_DB
            }
        })
        .collect();

    LongTermSpectrum {
        bands_db,
        centroid_hz: (total > 0.0).then(|| (weighted / total) as f32),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sine(hz: f32, amplitude: f32, seconds: f32, stereo_offset: f32) -> Vec<f32> {
        let frames = (48_000.0 * seconds) as usize;

        (0..frames)
            .flat_map(|index| {
                let phase = 2.0 * core::f32::consts::PI * hz * index as f32 / 48_000.0;

                [
                    amplitude * libm::sinf(phase),
                    amplitude * libm::sinf(phase + stereo_offset),
                ]
            })
            .collect()
    }

    #[test]
    fn a_sine_lands_in_its_band_with_its_level_and_no_width() {
        let metrics = measure(&sine(1_000.0, 0.5, 4.0, 0.0), 48_000.0);
        let loudest = metrics
            .bands_db
            .iter()
            .enumerate()
            .max_by(|left, right| left.1.total_cmp(right.1))
            .map(|(index, _)| index);

        assert_eq!(loudest, Some(16), "1 kHz band");
        assert!((metrics.peak_db.expect("peak") - -6.02).abs() < 0.1);
        assert!(
            (metrics.crest_db.expect("crest") - 3.01).abs() < 0.2,
            "sine crest"
        );
        assert!((metrics.centroid_hz.expect("centroid") - 1_000.0).abs() < 50.0);
        assert!(metrics.width < 1.0e-6);
    }

    #[test]
    fn silence_measures_as_floor_and_none() {
        let metrics = measure(&vec![0.0; 96_000], 48_000.0);

        assert!(metrics.integrated_lufs.is_none() && metrics.rms_db.is_none());
        assert!(metrics.bands_db.iter().all(|band| *band == BAND_FLOOR_DB));
    }
}

// Port of librosa 1.0 `hybrid_cqt` (ISC); the half-band resampler is the engine's FFT resampler, not soxr.

use std::sync::Arc;

use rustfft::num_complex::{Complex, Complex32, Complex64};
use rustfft::{Fft, FftPlanner};

pub const SAMPLE_RATE: u32 = 22_050;
pub const HOP: usize = 512;
pub const BINS_PER_OCTAVE: usize = 36;
pub const BINS: usize = 288;
const FMIN: f64 = 23.124_651_419_477_154;
const SPARSITY: f64 = 0.01;
const HANN_BANDWIDTH: f64 = 1.5;

#[derive(Debug, Clone)]
pub struct CqtFrames {
    pub frames: usize,
    pub data: Vec<f32>,
}

impl CqtFrames {
    pub fn frame(&self, frame: usize) -> &[f32] {
        &self.data[frame * BINS..(frame + 1) * BINS]
    }
}

struct Basis {
    n_fft: usize,
    rows: Vec<Vec<(usize, Complex32)>>,
}

pub fn hybrid_cqt(mono: &[f32]) -> CqtFrames {
    let sr = f64::from(SAMPLE_RATE);
    let tuning = estimate_tuning(mono, sr, BINS_PER_OCTAVE);
    let fmin = FMIN * 2f64.powf(tuning / BINS_PER_OCTAVE as f64);
    let freqs = frequencies(fmin, BINS);
    let alpha = relative_bandwidth();
    let lengths = wavelet_lengths(&freqs, sr, alpha);
    let pseudo = lengths
        .iter()
        .filter(|length| 2f64.powf(length.log2().ceil()) < (2 * HOP) as f64)
        .count();
    let full = BINS - pseudo;
    let mut planner = FftPlanner::new();
    let mut parts: Vec<(usize, Vec<Vec<f32>>)> = Vec::new();

    if pseudo > 0 {
        parts.push((
            pseudo,
            pseudo_cqt(mono, sr, &freqs[full..], alpha, &mut planner),
        ));
    }

    if full > 0 {
        parts.push((
            full,
            full_cqt(mono, sr, &freqs[..full], alpha, &mut planner),
        ));
    }

    let frames = parts
        .iter()
        .map(|(_, rows)| rows.first().map_or(0, Vec::len))
        .min()
        .unwrap_or(0);
    let mut data = vec![0.0f32; frames * BINS];
    let mut end = BINS;

    for (count, rows) in &parts {
        for (offset, row) in rows.iter().enumerate() {
            let bin = end - count + offset;

            for frame in 0..frames {
                data[frame * BINS + bin] = row[frame];
            }
        }

        end -= count;
    }

    CqtFrames { frames, data }
}

fn frequencies(fmin: f64, count: usize) -> Vec<f64> {
    (0..count)
        .map(|bin| fmin * 2f64.powf(bin as f64 / BINS_PER_OCTAVE as f64))
        .collect()
}

fn relative_bandwidth() -> f64 {
    let ratio = 2f64.powf(2.0 / BINS_PER_OCTAVE as f64);

    (ratio - 1.0) / (ratio + 1.0)
}

fn wavelet_lengths(freqs: &[f64], sr: f64, alpha: f64) -> Vec<f64> {
    let q = 1.0 / alpha;

    freqs.iter().map(|freq| q * sr / freq).collect()
}

fn filter_cutoff(freqs: &[f64], alpha: f64) -> f64 {
    let q = 1.0 / alpha;

    freqs
        .iter()
        .map(|freq| freq * (1.0 + 0.5 * HANN_BANDWIDTH / q))
        .fold(0.0, f64::max)
}

fn pseudo_cqt(
    mono: &[f32],
    sr: f64,
    freqs: &[f64],
    alpha: f64,
    planner: &mut FftPlanner<f32>,
) -> Vec<Vec<f32>> {
    let mut basis = filter_fft(sr, freqs, alpha, Some(HOP));

    for row in &mut basis.rows {
        for (_, value) in row.iter_mut() {
            *value = Complex32::new(value.norm(), 0.0);
        }
    }

    let window: Vec<f32> = periodic_hann(basis.n_fft)
        .iter()
        .map(|&w| w as f32)
        .collect();
    let scale = 1.0 / (basis.n_fft as f32).sqrt();
    let frames = 1 + mono.len() / HOP;
    let mut rows = vec![vec![0.0f32; frames]; basis.rows.len()];

    for_each_frame(
        mono,
        basis.n_fft,
        HOP,
        &window,
        planner,
        |frame, spectrum| {
            for (row, weights) in rows.iter_mut().zip(&basis.rows) {
                let value: f32 = weights
                    .iter()
                    .map(|(bin, weight)| weight.re * spectrum[*bin].norm())
                    .sum();

                row[frame] = value * scale;
            }
        },
    );

    rows
}

fn full_cqt(
    mono: &[f32],
    sr: f64,
    freqs: &[f64],
    alpha: f64,
    planner: &mut FftPlanner<f32>,
) -> Vec<Vec<f32>> {
    let n_bins = freqs.len();
    let octaves = n_bins.div_ceil(BINS_PER_OCTAVE);
    let n_filters = BINS_PER_OCTAVE.min(n_bins);
    let nyquist = sr / 2.0;
    let cutoff = filter_cutoff(freqs, alpha);
    let first = (((nyquist / cutoff).log2().ceil() as i64) - 2).max(0);
    let second = (HOP.trailing_zeros() as i64 - octaves as i64 + 1).max(0);
    let downsample = first.min(second) as u32;
    let mut signal: Vec<f32> = mono.to_vec();
    let mut my_sr = sr;
    let mut my_hop = HOP;

    if downsample > 0 {
        let factor = 1usize << downsample;

        my_hop /= factor;
        signal = halve(&signal, factor);
        my_sr /= factor as f64;
    }

    let base_sr = my_sr;
    let mut rows: Vec<Vec<Complex32>> = vec![Vec::new(); n_bins];

    for octave in 0..octaves {
        let hi = n_bins - n_filters * octave;
        let lo = hi.saturating_sub(n_filters);
        let mut basis = filter_fft(my_sr, &freqs[lo..hi], alpha, None);
        let gain = (base_sr / my_sr).sqrt() as f32;

        for row in &mut basis.rows {
            row.iter_mut().for_each(|(_, value)| *value *= gain);
        }

        let window = vec![1.0f32; basis.n_fft];
        let frames = 1 + signal.len() / my_hop;

        for row in &mut rows[lo..hi] {
            *row = vec![Complex32::new(0.0, 0.0); frames];
        }

        for_each_frame(
            &signal,
            basis.n_fft,
            my_hop,
            &window,
            planner,
            |frame, spectrum| {
                for (row, weights) in rows[lo..hi].iter_mut().zip(&basis.rows) {
                    row[frame] = weights
                        .iter()
                        .map(|(bin, weight)| weight * spectrum[*bin])
                        .sum();
                }
            },
        );

        if octave + 1 < octaves && lo > 0 {
            let next_top = freqs[lo - 1];

            if my_hop.is_multiple_of(2) && next_top <= my_sr / 5.0 {
                my_hop /= 2;
                my_sr /= 2.0;
                signal = halve(&signal, 2);
            }
        }
    }

    let lengths = wavelet_lengths(freqs, base_sr, alpha);

    rows.into_iter()
        .zip(lengths)
        .map(|(row, length)| {
            let scale = 1.0 / length.sqrt() as f32;

            row.into_iter().map(|value| value.norm() * scale).collect()
        })
        .collect()
}

fn halve(signal: &[f32], factor: usize) -> Vec<f32> {
    let wanted = signal.len().div_ceil(factor);
    let mut out = nodaw_dsp::sampler::wav::resample(signal, 1, factor as u32, 1)
        .unwrap_or_else(|_| signal.iter().step_by(factor).copied().collect());
    let scale = (factor as f32).sqrt();

    out.resize(wanted, 0.0);
    out.iter_mut().for_each(|value| *value *= scale);

    out
}

fn filter_fft(sr: f64, freqs: &[f64], alpha: f64, hop: Option<usize>) -> Basis {
    let lengths = wavelet_lengths(freqs, sr, alpha);
    let longest = lengths.iter().copied().fold(0.0, f64::max);
    let mut n_fft = 2f64.powf(longest.log2().ceil()) as usize;

    if let Some(hop) = hop {
        n_fft = n_fft.max(2f64.powf(1.0 + (hop as f64).log2().ceil()) as usize);
    }

    let fft = FftPlanner::<f64>::new().plan_fft_forward(n_fft);
    let rows = freqs
        .iter()
        .zip(&lengths)
        .map(|(&freq, &length)| {
            let mut frame = wavelet(freq, length, sr, n_fft);
            let scale = length / n_fft as f64;

            frame.iter_mut().for_each(|value| *value *= scale);
            fft.process(&mut frame);
            sparsify(&frame[..n_fft / 2 + 1])
        })
        .collect();

    Basis { n_fft, rows }
}

fn wavelet(freq: f64, length: f64, sr: f64, n_fft: usize) -> Vec<Complex64> {
    let start = (-length / 2.0).floor() as i64;
    let end = (length / 2.0).floor() as i64;
    let count = (end - start) as usize;
    let window = periodic_hann(count);
    let mut values: Vec<Complex64> = (start..end)
        .zip(&window)
        .map(|(n, w)| Complex::from_polar(*w, n as f64 * 2.0 * std::f64::consts::PI * freq / sr))
        .collect();
    let norm: f64 = values.iter().map(|value| value.norm()).sum();

    if norm > f64::MIN_POSITIVE {
        values.iter_mut().for_each(|value| *value /= norm);
    }

    let mut frame = vec![Complex64::new(0.0, 0.0); n_fft];
    let left = (n_fft - count) / 2;

    frame[left..left + count].copy_from_slice(&values);

    frame
}

fn sparsify(row: &[Complex64]) -> Vec<(usize, Complex32)> {
    let magnitudes: Vec<f64> = row.iter().map(|value| value.norm()).collect();
    let total: f64 = magnitudes.iter().sum();
    let mut sorted = magnitudes.clone();

    sorted.sort_by(f64::total_cmp);

    let mut cumulative = 0.0;
    let mut threshold = sorted.last().copied().unwrap_or(0.0);

    for value in &sorted {
        cumulative += value / total;

        if cumulative >= SPARSITY {
            threshold = *value;

            break;
        }
    }

    row.iter()
        .zip(&magnitudes)
        .enumerate()
        .filter(|(_, (_, magnitude))| **magnitude >= threshold)
        .map(|(bin, (value, _))| (bin, Complex32::new(value.re as f32, value.im as f32)))
        .collect()
}

fn for_each_frame(
    signal: &[f32],
    n_fft: usize,
    hop: usize,
    window: &[f32],
    planner: &mut FftPlanner<f32>,
    mut visit: impl FnMut(usize, &[Complex32]),
) {
    let fft: Arc<dyn Fft<f32>> = planner.plan_fft_forward(n_fft);
    let frames = 1 + signal.len() / hop;
    let half = n_fft / 2;
    let mut buffer = vec![Complex32::new(0.0, 0.0); n_fft];

    for frame in 0..frames {
        let start = (frame * hop) as isize - half as isize;

        for (index, slot) in buffer.iter_mut().enumerate() {
            let position = start + index as isize;
            let sample = if position < 0 || position >= signal.len() as isize {
                0.0
            } else {
                signal[position as usize]
            };

            *slot = Complex32::new(sample * window[index], 0.0);
        }

        fft.process(&mut buffer);
        visit(frame, &buffer);
    }
}

fn periodic_hann(length: usize) -> Vec<f64> {
    (0..length)
        .map(|n| 0.5 - 0.5 * (2.0 * std::f64::consts::PI * n as f64 / length as f64).cos())
        .collect()
}

pub fn estimate_tuning(mono: &[f32], sr: f64, bins_per_octave: usize) -> f64 {
    const N_FFT: usize = 2048;
    const PIP_HOP: usize = 512;

    let window: Vec<f32> = periodic_hann(N_FFT).iter().map(|&w| w as f32).collect();
    let mut planner = FftPlanner::new();
    let bins = N_FFT / 2 + 1;
    let mut pitches = Vec::new();
    let mut magnitudes = Vec::new();

    for_each_frame(mono, N_FFT, PIP_HOP, &window, &mut planner, |_, frame| {
        let s: Vec<f32> = frame[..bins].iter().map(|value| value.norm()).collect();
        let reference = 0.1 * s.iter().copied().fold(0.0f32, f32::max);
        let gated: Vec<f32> = s
            .iter()
            .map(|&value| if value > reference { value } else { 0.0 })
            .collect();

        for bin in 1..bins {
            let freq = bin as f64 * sr / N_FFT as f64;

            if !(150.0..4000.0).contains(&freq) {
                continue;
            }

            let local_max = if bin + 1 == bins {
                gated[bin] > gated[bin - 1]
            } else {
                gated[bin] > gated[bin - 1] && gated[bin] >= gated[bin + 1]
            };

            if !local_max {
                continue;
            }

            let shift = if bin + 1 == bins {
                0.0
            } else {
                let a = f64::from(s[bin + 1] + s[bin - 1] - 2.0 * s[bin]);
                let b = f64::from(s[bin + 1] - s[bin - 1]) / 2.0;

                if b.abs() >= a.abs() {
                    0.0
                } else {
                    -b / a
                }
            };
            let gradient = if bin + 1 == bins {
                f64::from(s[bin] - s[bin - 1])
            } else {
                f64::from(s[bin + 1] - s[bin - 1]) / 2.0
            };
            let pitch = (bin as f64 + shift) * sr / N_FFT as f64;

            if pitch > 0.0 {
                pitches.push(pitch);
                magnitudes.push(f64::from(s[bin]) + 0.5 * gradient * shift);
            }
        }
    });

    if pitches.is_empty() {
        return 0.0;
    }

    let threshold = median(&magnitudes);
    let mut counts = [0usize; 100];

    for (pitch, magnitude) in pitches.iter().zip(&magnitudes) {
        if *magnitude < threshold {
            continue;
        }

        let octaves = (pitch / (440.0 / 16.0)).log2();
        let mut residual = (bins_per_octave as f64 * octaves).rem_euclid(1.0);

        if residual >= 0.5 {
            residual -= 1.0;
        }

        let index = (((residual + 0.5) / 0.01).floor() as usize).min(99);

        counts[index] += 1;
    }

    let best = counts
        .iter()
        .enumerate()
        .fold(
            (0, 0),
            |best, (index, &count)| if count > best.1 { (index, count) } else { best },
        )
        .0;

    -0.5 + best as f64 * 0.01
}

fn median(values: &[f64]) -> f64 {
    let mut sorted = values.to_vec();

    sorted.sort_by(f64::total_cmp);

    let middle = sorted.len() / 2;

    if sorted.len().is_multiple_of(2) {
        0.5 * (sorted[middle - 1] + sorted[middle])
    } else {
        sorted[middle]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tone(hz: f64, seconds: f64) -> Vec<f32> {
        (0..(seconds * f64::from(SAMPLE_RATE)) as usize)
            .map(|n| {
                (0.5 * (2.0 * std::f64::consts::PI * hz * n as f64 / f64::from(SAMPLE_RATE)).sin())
                    as f32
            })
            .collect()
    }

    fn strongest_bin(cqt: &CqtFrames) -> usize {
        let frame = cqt.frame(cqt.frames / 2);

        (0..BINS)
            .max_by(|&left, &right| frame[left].total_cmp(&frame[right]))
            .unwrap_or(0)
    }

    #[test]
    fn a_tone_peaks_in_its_bin_low_and_high() {
        assert_eq!(strongest_bin(&hybrid_cqt(&tone(440.0, 3.0))), 153);
        assert_eq!(strongest_bin(&hybrid_cqt(&tone(55.0, 3.0))), 45);
        assert_eq!(strongest_bin(&hybrid_cqt(&tone(1760.0, 3.0))), 225);
    }

    #[test]
    fn tuning_matches_librosa() {
        let detuned = 440.0 * 2f64.powf(20.0 / 1200.0);
        let tuning = estimate_tuning(&tone(detuned, 2.0), f64::from(SAMPLE_RATE), BINS_PER_OCTAVE);
        let plain = estimate_tuning(&tone(440.0, 2.0), f64::from(SAMPLE_RATE), BINS_PER_OCTAVE);

        assert!((tuning + 0.47).abs() < 0.005, "tuning {tuning}");
        assert!((plain - 0.03).abs() < 0.005, "tuning {plain}");
    }
}

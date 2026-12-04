use rustfft::num_complex::Complex32;
use rustfft::FftPlanner;

pub const FFT_SIZE: usize = 1024;
pub const HOP: usize = 512;
pub const MEL_BANDS: usize = 64;
pub const DB_FLOOR: f32 = -90.0;
const LOW_HZ: f32 = 250.0;
const HIGH_HZ: f32 = 4_000.0;

pub struct Spectrogram {
    pub frames: usize,
    pub bands: usize,
    pub data_db: Vec<f32>,
}

pub struct Transient {
    pub frame: u64,
    pub strength: f32,
}

fn hann() -> Vec<f32> {
    (0..FFT_SIZE)
        .map(|index| {
            0.5 - 0.5 * libm::cosf(core::f32::consts::TAU * index as f32 / FFT_SIZE as f32)
        })
        .collect()
}

fn hz_to_mel(hz: f32) -> f32 {
    2_595.0 * libm::log10f(1.0 + hz / 700.0)
}

fn mel_to_hz(mel: f32) -> f32 {
    700.0 * (libm::exp10f(mel / 2_595.0) - 1.0)
}

pub fn band_centers_hz(sample_rate: f32, bands: usize) -> Vec<f32> {
    let low = hz_to_mel(20.0);
    let high = hz_to_mel(sample_rate * 0.5);

    (0..bands)
        .map(|band| mel_to_hz(low + (high - low) * (band as f32 + 0.5) / bands as f32))
        .collect()
}

fn mel_filters(sample_rate: f32, bands: usize) -> Vec<Vec<(usize, f32)>> {
    let bins = FFT_SIZE / 2 + 1;
    let low = hz_to_mel(20.0);
    let high = hz_to_mel(sample_rate * 0.5);
    let mut filters = Vec::with_capacity(bands);

    for band in 0..bands {
        let start = low + (high - low) * band as f32 / bands as f32;
        let center = low + (high - low) * (band as f32 + 0.5) / bands as f32;
        let end = low + (high - low) * (band as f32 + 1.0) / bands as f32;
        let start_hz = mel_to_hz(start);
        let center_hz = mel_to_hz(center);
        let end_hz = mel_to_hz(end);
        let mut weights = Vec::new();

        for bin in 0..bins {
            let hz = bin as f32 * sample_rate / FFT_SIZE as f32;
            let weight = if hz >= start_hz && hz <= center_hz {
                (hz - start_hz) / (center_hz - start_hz).max(1.0e-6)
            } else if hz > center_hz && hz <= end_hz {
                (end_hz - hz) / (end_hz - center_hz).max(1.0e-6)
            } else {
                0.0
            };

            if weight > 0.0 {
                weights.push((bin, weight));
            }
        }

        filters.push(weights);
    }

    filters
}

fn mono(samples: &[f32]) -> Vec<f32> {
    samples
        .chunks_exact(2)
        .map(|frame| (frame[0] + frame[1]) * 0.5)
        .collect()
}

fn power_frames(samples: &[f32]) -> Vec<Vec<f32>> {
    let signal = mono(samples);
    let window = hann();
    let mut planner = FftPlanner::<f32>::new();
    let fft = planner.plan_fft_forward(FFT_SIZE);
    let mut frames = Vec::new();
    let mut start = 0usize;

    while start + FFT_SIZE <= signal.len() {
        let mut buffer: Vec<Complex32> = (0..FFT_SIZE)
            .map(|index| Complex32::new(signal[start + index] * window[index], 0.0))
            .collect();

        fft.process(&mut buffer);

        let normalization = (FFT_SIZE as f32 * 0.5).powi(2);
        frames.push(
            buffer[..FFT_SIZE / 2 + 1]
                .iter()
                .map(|bin| bin.norm_sqr() / normalization)
                .collect(),
        );
        start += HOP;
    }

    frames
}

pub struct SpectrumAnalysis {
    pub spectrogram: Spectrogram,
    pub bands: [f32; 3],
    pub transients: Vec<Transient>,
}

pub fn analyze(samples: &[f32], sample_rate: f32) -> SpectrumAnalysis {
    let frames = power_frames(samples);
    let spectrogram = spectrogram_from_frames(&frames, sample_rate);
    let bands = bands_from_frames(&frames, sample_rate);
    let transients = transients_from_frames(&frames);

    SpectrumAnalysis {
        spectrogram,
        bands,
        transients,
    }
}

pub fn spectrogram(samples: &[f32], sample_rate: f32) -> Spectrogram {
    spectrogram_from_frames(&power_frames(samples), sample_rate)
}

fn spectrogram_from_frames(frames: &[Vec<f32>], sample_rate: f32) -> Spectrogram {
    let filters = mel_filters(sample_rate, MEL_BANDS);
    let mut data_db = Vec::with_capacity(frames.len() * MEL_BANDS);

    for power in frames {
        for filter in &filters {
            let mut sum = 0.0f32;

            for (bin, weight) in filter {
                sum += power[*bin] * weight;
            }

            let db = 10.0 * libm::log10f(sum + 1.0e-12);

            data_db.push(db.clamp(DB_FLOOR, 0.0));
        }
    }

    Spectrogram {
        frames: frames.len(),
        bands: MEL_BANDS,
        data_db,
    }
}

pub fn waveform_envelope(samples: &[f32], columns: usize) -> Vec<(f32, f32)> {
    let signal = mono(samples);

    if signal.is_empty() || columns == 0 {
        return Vec::new();
    }

    let mut envelope = Vec::with_capacity(columns);

    for column in 0..columns {
        let from = column * signal.len() / columns;
        let to = ((column + 1) * signal.len() / columns)
            .max(from + 1)
            .min(signal.len());
        let mut min = f32::MAX;
        let mut max = f32::MIN;

        for sample in &signal[from..to] {
            min = min.min(*sample);
            max = max.max(*sample);
        }

        envelope.push((min, max));
    }

    envelope
}

pub fn band_energies(samples: &[f32], sample_rate: f32) -> [f32; 3] {
    bands_from_frames(&power_frames(samples), sample_rate)
}

fn bands_from_frames(frames: &[Vec<f32>], sample_rate: f32) -> [f32; 3] {
    let mut sums = [0.0f32; 3];
    let mut counts = [0usize; 3];

    for power in frames {
        for (bin, value) in power.iter().enumerate() {
            let hz = bin as f32 * sample_rate / FFT_SIZE as f32;
            let band = if hz < LOW_HZ {
                0
            } else if hz < HIGH_HZ {
                1
            } else {
                2
            };

            sums[band] += value;
            counts[band] += 1;
        }
    }

    [0usize, 1, 2]
        .map(|band| 10.0 * libm::log10f(sums[band] / counts[band].max(1) as f32 + 1.0e-12))
}

pub fn transients(samples: &[f32]) -> Vec<Transient> {
    transients_from_frames(&power_frames(samples))
}

fn transients_from_frames(frames: &[Vec<f32>]) -> Vec<Transient> {
    if frames.len() < 4 {
        return Vec::new();
    }

    let energies: Vec<f32> = frames
        .iter()
        .map(|power| power.iter().sum::<f32>())
        .collect();
    let mut flux = Vec::with_capacity(energies.len());

    for index in 1..energies.len() {
        flux.push((energies[index] - energies[index - 1]).max(0.0));
    }

    let mean = flux.iter().sum::<f32>() / flux.len() as f32;
    let variance = flux.iter().map(|value| (value - mean).powi(2)).sum::<f32>() / flux.len() as f32;
    let threshold = mean + 3.0 * libm::sqrtf(variance);
    let mut found = Vec::new();

    for (index, value) in flux.iter().enumerate() {
        if *value > threshold && *value > 1.0e-6 {
            found.push(Transient {
                frame: (index as u64 + 1) * HOP as u64,
                strength: if mean > 0.0 { *value / mean } else { 0.0 },
            });
        }
    }

    found
}

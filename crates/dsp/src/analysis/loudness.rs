// BS.1770-4 K-weighting coefficients (Table 1), valid only at the engine's fixed 48 kHz; stage 1 high shelf.
const SHELF_B: [f32; 3] = [1.535_124_9, -2.691_696_2, 1.198_392_8];
const SHELF_A: [f32; 3] = [1.0, -1.690_659_3, 0.732_480_77];
const HIGHPASS_B: [f32; 3] = [1.0, -2.0, 1.0];
const HIGHPASS_A: [f32; 3] = [1.0, -1.990_047_5, 0.990_072_25];

const BLOCK_FRAMES: usize = 19_200;
const BLOCK_HOP: usize = 4_800;
const SHORT_TERM_FRAMES: usize = 144_000;
const SHORT_TERM_HOP: usize = 48_000;
const ABSOLUTE_GATE: f32 = -70.0;
const RELATIVE_GATE: f32 = -10.0;
const RANGE_HOP: usize = 4_800;
const RANGE_RELATIVE_GATE: f32 = -20.0;
const RANGE_LOW_PERCENTILE: f32 = 0.10;
const RANGE_HIGH_PERCENTILE: f32 = 0.95;
const OFFSET: f32 = -0.691;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LoudnessMetrics {
    pub integrated_lufs: Option<f32>,
    pub short_term_max_lufs: Option<f32>,
    pub true_peak: f32,
    pub sample_peak: f32,
    pub non_finite: u64,
}

impl LoudnessMetrics {
    pub fn to_json(self) -> serde_json::Value {
        serde_json::json!({
            "integratedLufs": self.integrated_lufs,
            "shortTermMaxLufs": self.short_term_max_lufs,
            "truePeak": self.true_peak,
            "truePeakDb": linear_to_db(self.true_peak),
            "samplePeak": self.sample_peak,
            "nonFinite": self.non_finite,
        })
    }
}

#[derive(Clone, Copy, Default)]
struct Biquad {
    x1: f32,
    x2: f32,
    y1: f32,
    y2: f32,
}

impl Biquad {
    #[inline(always)]
    fn next(&mut self, b: [f32; 3], a: [f32; 3], input: f32) -> f32 {
        let output =
            b[0] * input + b[1] * self.x1 + b[2] * self.x2 - a[1] * self.y1 - a[2] * self.y2;

        self.x2 = self.x1;
        self.x1 = input;
        self.y2 = self.y1;
        self.y1 = output;

        output
    }
}

fn k_weight(samples: &[f32], channel: usize) -> Vec<f32> {
    let mut shelf = Biquad::default();
    let mut highpass = Biquad::default();
    let mut out = Vec::with_capacity(samples.len() / 2);

    for frame in samples.chunks_exact(2) {
        let sample = frame[channel];
        let shaped = shelf.next(SHELF_B, SHELF_A, sample);

        out.push(highpass.next(HIGHPASS_B, HIGHPASS_A, shaped));
    }

    out
}

pub fn k_weighted(samples: &[f32]) -> [Vec<f32>; 2] {
    [k_weight(samples, 0), k_weight(samples, 1)]
}

pub fn span_lufs(channels: &[Vec<f32>; 2], from: usize, to: usize) -> f32 {
    let end = to.min(channels[0].len());
    let start = from.min(end);

    loudness_of(mean_square(&channels[0][start..end]) + mean_square(&channels[1][start..end]))
}

fn mean_square(window: &[f32]) -> f32 {
    if window.is_empty() {
        return 0.0;
    }

    window.iter().map(|sample| sample * sample).sum::<f32>() / window.len() as f32
}

fn loudness_of(sum: f32) -> f32 {
    if sum <= 0.0 {
        return f32::NEG_INFINITY;
    }

    OFFSET + 10.0 * libm::log10f(sum)
}

pub fn measure(samples: &[f32], sample_rate: f32) -> LoudnessMetrics {
    let mut metrics = measure_levels(samples, sample_rate);

    if samples.len() >= 2 {
        metrics.true_peak = crate::dsp::oversample::true_peak_interleaved(samples, 2);
    }

    metrics
}

pub(crate) fn measure_levels(samples: &[f32], sample_rate: f32) -> LoudnessMetrics {
    debug_assert_eq!(sample_rate, 48_000.0);

    let frames = samples.len() / 2;
    let mut non_finite = 0u64;
    let mut sample_peak = 0.0f32;

    for &sample in samples {
        if !sample.is_finite() {
            non_finite += 1;
            continue;
        }

        sample_peak = sample_peak.max(sample.abs());
    }

    if frames == 0 {
        return LoudnessMetrics {
            integrated_lufs: None,
            short_term_max_lufs: None,
            true_peak: 0.0,
            sample_peak: 0.0,
            non_finite,
        };
    }

    let left = k_weight(samples, 0);
    let right = k_weight(samples, 1);

    let mut blocks: Vec<(f32, f32)> = Vec::new();
    let mut start = 0usize;

    while start + BLOCK_FRAMES <= frames {
        let sum = mean_square(&left[start..start + BLOCK_FRAMES])
            + mean_square(&right[start..start + BLOCK_FRAMES]);

        blocks.push((sum, loudness_of(sum)));
        start += BLOCK_HOP;
    }

    let above_absolute: Vec<(f32, f32)> = blocks
        .iter()
        .copied()
        .filter(|(_, loudness)| *loudness > ABSOLUTE_GATE)
        .collect();
    let integrated_lufs = if above_absolute.is_empty() {
        None
    } else {
        let mean =
            above_absolute.iter().map(|(sum, _)| *sum).sum::<f32>() / above_absolute.len() as f32;
        let relative_gate = loudness_of(mean) + RELATIVE_GATE;
        let gated: Vec<f32> = above_absolute
            .iter()
            .filter(|(_, loudness)| *loudness > relative_gate)
            .map(|(sum, _)| *sum)
            .collect();

        if gated.is_empty() {
            None
        } else {
            let mean = gated.iter().sum::<f32>() / gated.len() as f32;

            Some(loudness_of(mean))
        }
    };

    let mut short_term_max_lufs = None;
    let mut window_start = 0usize;

    while window_start + SHORT_TERM_FRAMES <= frames {
        let sum = mean_square(&left[window_start..window_start + SHORT_TERM_FRAMES])
            + mean_square(&right[window_start..window_start + SHORT_TERM_FRAMES]);
        let value = loudness_of(sum);

        if value.is_finite() {
            short_term_max_lufs =
                Some(short_term_max_lufs.map_or(value, |current: f32| current.max(value)));
        }

        window_start += SHORT_TERM_HOP;
    }

    LoudnessMetrics {
        integrated_lufs,
        short_term_max_lufs,
        true_peak: sample_peak,
        sample_peak,
        non_finite,
    }
}

const LOUD_SECTIONS_PERCENTILE: f32 = 0.90;

pub fn loud_sections_lufs(samples: &[f32]) -> Option<f32> {
    let [left, right] = k_weighted(samples);
    let frames = left.len();
    let window = SHORT_TERM_FRAMES.min(frames);
    let mut windows = Vec::new();
    let mut start = 0usize;

    while window > 0 && start + window <= frames {
        let value = loudness_of(
            mean_square(&left[start..start + window]) + mean_square(&right[start..start + window]),
        );

        if value.is_finite() && value > ABSOLUTE_GATE {
            windows.push(value);
        }

        start += SHORT_TERM_HOP;
    }

    if windows.is_empty() {
        return None;
    }

    windows.sort_by(f32::total_cmp);

    Some(percentile(&windows, LOUD_SECTIONS_PERCENTILE))
}

pub fn linear_to_db(value: f32) -> Option<f32> {
    if value <= 0.0 {
        return None;
    }

    Some(20.0 * libm::log10f(value))
}

pub fn loudness_range(samples: &[f32], sample_rate: f32) -> Option<f32> {
    debug_assert_eq!(sample_rate, 48_000.0);

    let frames = samples.len() / 2;

    if frames < SHORT_TERM_FRAMES {
        return None;
    }

    let energy = channel_energy_prefix(samples);
    let mut windows: Vec<(f64, f32)> = Vec::new();
    let mut start = 0usize;

    while start + SHORT_TERM_FRAMES <= frames {
        let mean = (energy[start + SHORT_TERM_FRAMES] - energy[start]) / SHORT_TERM_FRAMES as f64;
        let value = loudness_of(mean as f32);

        if value > ABSOLUTE_GATE {
            windows.push((mean, value));
        }

        start += RANGE_HOP;
    }

    if windows.is_empty() {
        return None;
    }

    let mean = windows.iter().map(|(power, _)| *power).sum::<f64>() / windows.len() as f64;
    let gate = loudness_of(mean as f32) + RANGE_RELATIVE_GATE;
    let mut gated: Vec<f32> = windows
        .iter()
        .map(|(_, value)| *value)
        .filter(|value| *value > gate)
        .collect();

    if gated.len() < 2 {
        return None;
    }

    gated.sort_by(f32::total_cmp);

    Some(percentile(&gated, RANGE_HIGH_PERCENTILE) - percentile(&gated, RANGE_LOW_PERCENTILE))
}

fn channel_energy_prefix(samples: &[f32]) -> Vec<f64> {
    let left = k_weight(samples, 0);
    let right = k_weight(samples, 1);
    let mut prefix = Vec::with_capacity(left.len() + 1);
    let mut total = 0.0f64;

    prefix.push(total);

    for (l, r) in left.iter().zip(&right) {
        total += f64::from(l * l) + f64::from(r * r);
        prefix.push(total);
    }

    prefix
}

fn percentile(sorted: &[f32], fraction: f32) -> f32 {
    let index = libm::roundf(fraction * (sorted.len() - 1) as f32) as usize;

    sorted[index.min(sorted.len() - 1)]
}

use crate::analysis::loudness::linear_to_db;
use crate::analysis::spectrum;

pub const ACTIVE_FLOOR_DBFS: f32 = -60.0;
const ATTACK_PEAK_RATIO: f32 = 0.9;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct EventWindowMetrics {
    pub duration_ms: Option<f32>,
    pub rms_dbfs: Option<f32>,
    pub peak_dbfs: Option<f32>,
    pub attack_ms: Option<f32>,
    pub centroid_hz: Option<f32>,
}

impl EventWindowMetrics {
    pub fn to_json(self) -> serde_json::Value {
        serde_json::json!({
            "durationMs": self.duration_ms,
            "rmsDbfs": self.rms_dbfs,
            "peakDbfs": self.peak_dbfs,
            "attackMs": self.attack_ms,
            "centroidHz": self.centroid_hz,
        })
    }
}

fn active_bounds(samples: &[f32]) -> Option<(usize, usize)> {
    let threshold = 10f32.powf(ACTIVE_FLOOR_DBFS / 20.0);
    let frames = samples.len() / 2;
    let mut first: Option<usize> = None;
    let mut last = 0usize;

    for frame in 0..frames {
        let magnitude = frame_magnitude(samples, frame);

        if magnitude >= threshold {
            first.get_or_insert(frame);
            last = frame;
        }
    }

    first.map(|first| (first, last))
}

fn frame_magnitude(samples: &[f32], frame: usize) -> f32 {
    samples[frame * 2].abs().max(samples[frame * 2 + 1].abs())
}

fn attack_ms(samples: &[f32], first: usize, last: usize, sample_rate: f32) -> Option<f32> {
    let peak = (first..=last).fold(0.0f32, |peak, frame| {
        peak.max(frame_magnitude(samples, frame))
    });

    if peak <= 1.0e-9 {
        return None;
    }

    let target = peak * ATTACK_PEAK_RATIO;

    for frame in first..=last {
        if frame_magnitude(samples, frame) >= target {
            return Some((frame - first) as f32 * 1_000.0 / sample_rate);
        }
    }

    None
}

fn centroid_hz(samples: &[f32], sample_rate: f32) -> Option<f32> {
    if samples.len() < spectrum::FFT_SIZE * 2 {
        return None;
    }

    let analysis = spectrum::analyze(samples, sample_rate);
    let spectrogram = &analysis.spectrogram;

    if spectrogram.frames == 0 || spectrogram.bands == 0 {
        return None;
    }

    let centers = spectrum::band_centers_hz(sample_rate, spectrogram.bands);
    let mut weighted = 0.0f64;
    let mut total = 0.0f64;

    for frame in 0..spectrogram.frames {
        for (band, center) in centers.iter().enumerate() {
            let db = f64::from(spectrogram.data_db[frame * spectrogram.bands + band]);
            let power = 10f64.powf(db / 10.0);

            weighted += power * f64::from(*center);
            total += power;
        }
    }

    if total <= 0.0 {
        return None;
    }

    Some((weighted / total) as f32)
}

pub fn event_window(samples: &[f32], sample_rate: f32) -> EventWindowMetrics {
    let Some((first, last)) = active_bounds(samples) else {
        return EventWindowMetrics {
            duration_ms: None,
            rms_dbfs: None,
            peak_dbfs: None,
            attack_ms: None,
            centroid_hz: None,
        };
    };

    let mut sum = 0.0f64;
    let mut peak = 0.0f32;
    let mut count = 0u64;

    for frame in first..=last {
        for sample in &samples[frame * 2..frame * 2 + 2] {
            sum += f64::from(*sample) * f64::from(*sample);
            peak = peak.max(sample.abs());
            count += 1;
        }
    }

    let rms = if count == 0 {
        0.0
    } else {
        (sum / count as f64).sqrt() as f32
    };

    EventWindowMetrics {
        duration_ms: Some((last - first + 1) as f32 * 1_000.0 / sample_rate),
        rms_dbfs: linear_to_db(rms),
        peak_dbfs: linear_to_db(peak),
        attack_ms: attack_ms(samples, first, last, sample_rate),
        centroid_hz: centroid_hz(samples, sample_rate),
    }
}

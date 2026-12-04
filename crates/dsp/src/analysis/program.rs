use super::loudness::linear_to_db;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ProgramMetrics {
    pub rms_dbfs: Option<f32>,
    pub crest_factor_db: Option<f32>,
    pub stereo_correlation: Option<f32>,
}

impl ProgramMetrics {
    pub fn to_json(self) -> serde_json::Value {
        serde_json::json!({
            "rmsDbfs": self.rms_dbfs,
            "crestFactorDb": self.crest_factor_db,
            "stereoCorrelation": self.stereo_correlation,
        })
    }
}

pub fn measure(samples: &[f32]) -> ProgramMetrics {
    let mut energy = 0.0f64;
    let mut peak = 0.0f32;
    let mut count = 0u64;
    let mut left_energy = 0.0f64;
    let mut right_energy = 0.0f64;
    let mut cross = 0.0f64;
    let mut left_sum = 0.0f64;
    let mut right_sum = 0.0f64;
    let mut frames = 0u64;

    for frame in samples.chunks_exact(2) {
        let (left, right) = (frame[0], frame[1]);

        if !left.is_finite() || !right.is_finite() {
            continue;
        }

        let (l, r) = (f64::from(left), f64::from(right));

        peak = peak.max(left.abs()).max(right.abs());
        energy += l * l + r * r;
        count += 2;
        left_sum += l;
        right_sum += r;
        left_energy += l * l;
        right_energy += r * r;
        cross += l * r;
        frames += 1;
    }

    let rms = if count == 0 {
        0.0
    } else {
        (energy / count as f64).sqrt() as f32
    };
    let rms_dbfs = linear_to_db(rms);
    let crest_factor_db = match (linear_to_db(peak), rms_dbfs) {
        (Some(peak_db), Some(rms_db)) => Some(peak_db - rms_db),
        _ => None,
    };

    ProgramMetrics {
        rms_dbfs,
        crest_factor_db,
        stereo_correlation: correlation(Moments {
            frames,
            left_sum,
            right_sum,
            left_energy,
            right_energy,
            cross,
        }),
    }
}

struct Moments {
    frames: u64,
    left_sum: f64,
    right_sum: f64,
    left_energy: f64,
    right_energy: f64,
    cross: f64,
}

const SILENT_VARIANCE: f64 = 1e-14;

fn correlation(moments: Moments) -> Option<f32> {
    if moments.frames == 0 {
        return None;
    }

    let n = moments.frames as f64;
    let left_mean = moments.left_sum / n;
    let right_mean = moments.right_sum / n;
    let left_variance = moments.left_energy / n - left_mean * left_mean;
    let right_variance = moments.right_energy / n - right_mean * right_mean;

    if left_variance <= SILENT_VARIANCE || right_variance <= SILENT_VARIANCE {
        return None;
    }

    let covariance = moments.cross / n - left_mean * right_mean;

    Some((covariance / (left_variance * right_variance).sqrt()).clamp(-1.0, 1.0) as f32)
}

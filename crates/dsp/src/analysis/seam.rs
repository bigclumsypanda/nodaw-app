#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SeamMetrics {
    pub delta: f32,
    pub derivative_delta: f32,
    pub period_rms: f32,
    pub level: f32,
}

pub fn seam(samples: &[f32], period_frames: usize) -> Option<SeamMetrics> {
    let frames = samples.len() / 2;

    if period_frames < 2 || frames < period_frames * 2 {
        return None;
    }

    let period_samples = period_frames * 2;
    let second_start = frames * 2 - period_samples;
    let first_start = second_start - period_samples;
    let first = &samples[first_start..second_start];
    let second = &samples[second_start..];
    let mut delta = 0.0f32;
    let mut derivative_delta = 0.0f32;
    let mut difference_energy = 0.0f32;
    let mut level_energy = 0.0f32;

    for channel in 0..2 {
        let last = first[period_samples - 2 + channel];
        let first_second = second[channel];
        let previous = first[period_samples - 4 + channel];
        let next = second[2 + channel];

        delta = delta.max((first_second - last).abs());
        derivative_delta = derivative_delta.max(((next - first_second) - (last - previous)).abs());
    }

    for index in 0..period_samples {
        let difference = first[index] - second[index];

        difference_energy += difference * difference;
        level_energy += second[index] * second[index];
    }

    let period_rms = if level_energy > 0.0 {
        libm::sqrtf(difference_energy / level_energy)
    } else {
        0.0
    };

    Some(SeamMetrics {
        delta,
        derivative_delta,
        period_rms,
        level: libm::sqrtf(level_energy / period_samples as f32),
    })
}

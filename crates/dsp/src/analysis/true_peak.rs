const OVERSAMPLE: usize = 16;
const TAPS: usize = 32;
const BETA: f64 = 10.0;

fn bessel_i0(x: f64) -> f64 {
    let quarter_square = x * x * 0.25;
    let mut term = 1.0f64;
    let mut sum = 1.0f64;

    for k in 1..=64u32 {
        term *= quarter_square / (k * k) as f64;
        sum += term;
    }

    sum
}

fn phases() -> Vec<[f64; TAPS]> {
    let total = OVERSAMPLE * TAPS;
    let center = (total - 1) as f64 / 2.0;
    let normalizer = bessel_i0(BETA);
    let mut fir = vec![0.0f64; total];

    for (index, coefficient) in fir.iter_mut().enumerate() {
        let x = (index as f64 - center) / OVERSAMPLE as f64;
        let sinc = if x.abs() < 1.0e-12 {
            1.0
        } else {
            (std::f64::consts::PI * x).sin() / (std::f64::consts::PI * x)
        };
        let position = 2.0 * index as f64 / (total - 1) as f64 - 1.0;
        let window = bessel_i0(BETA * (1.0 - position * position).max(0.0).sqrt()) / normalizer;

        *coefficient = sinc * window;
    }

    let mut result = vec![[0.0f64; TAPS]; OVERSAMPLE];

    for (phase_index, phase) in result.iter_mut().enumerate() {
        let mut sum = 0.0f64;

        for (tap, coefficient) in phase.iter_mut().enumerate() {
            *coefficient = fir[tap * OVERSAMPLE + phase_index];
            sum += *coefficient;
        }

        for coefficient in phase.iter_mut() {
            *coefficient /= sum;
        }
    }

    result
}

pub fn true_peak_16x(samples: &[f32], channels: usize) -> f32 {
    let phases = phases();
    let channels = channels.max(1);
    let frames = samples.len() / channels;
    let mut peak = 0.0f64;

    for frame in 0..frames {
        for channel in 0..channels {
            for phase in &phases {
                let mut value = 0.0f64;
                let taps = TAPS.min(frame + 1);

                for tap in 0..taps {
                    value += phase[tap] * samples[(frame - tap) * channels + channel] as f64;
                }

                peak = peak.max(value.abs());
            }
        }
    }

    peak as f32
}

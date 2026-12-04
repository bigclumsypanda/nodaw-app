pub const OVERSAMPLE: usize = 8;
pub const PHASE_TAPS: usize = 32;
const FIR_TAPS: usize = OVERSAMPLE * PHASE_TAPS;

const KAISER_BETA: f32 = 8.6;
const CENTER_LOW: usize = (FIR_TAPS - 1) / (2 * OVERSAMPLE);
const CENTER_HIGH: usize = CENTER_LOW + 1;

pub const PEAK_CENTER_TAP: usize = CENTER_LOW;

pub(crate) fn bessel_i0(x: f32) -> f32 {
    let quarter_square = x * x * 0.25;
    let mut term = 1.0f32;
    let mut sum = 1.0f32;

    for k in 1..=32u32 {
        term *= quarter_square / (k * k) as f32;
        sum += term;
    }

    sum
}

pub fn build_phases() -> [[f32; PHASE_TAPS]; OVERSAMPLE] {
    let mut fir = [0.0f32; FIR_TAPS];
    let center = (FIR_TAPS - 1) as f32 / 2.0;
    let normalizer = bessel_i0(KAISER_BETA);

    for (index, coefficient) in fir.iter_mut().enumerate() {
        let x = (index as f32 - center) / OVERSAMPLE as f32;
        let sinc = if x.abs() < 1.0e-6 {
            1.0
        } else {
            libm::sinf(core::f32::consts::PI * x) / (core::f32::consts::PI * x)
        };
        let position = 2.0 * index as f32 / (FIR_TAPS - 1) as f32 - 1.0;
        let window = bessel_i0(KAISER_BETA * libm::sqrtf(1.0 - position * position)) / normalizer;

        *coefficient = sinc * window;
    }

    let mut phases = [[0.0f32; PHASE_TAPS]; OVERSAMPLE];

    for (phase_index, phase) in phases.iter_mut().enumerate() {
        let mut sum = 0.0f32;

        for (tap, coefficient) in phase.iter_mut().enumerate() {
            *coefficient = fir[tap * OVERSAMPLE + phase_index];
            sum += *coefficient;
        }

        if sum.abs() > 1.0e-9 {
            for coefficient in phase.iter_mut() {
                *coefficient /= sum;
            }
        }
    }

    phases
}

// Each point sums its taps in plain dot-product order, so the peak is bit-identical to a phase-by-phase sum.
#[derive(Clone)]
pub struct TruePeakMeter {
    taps: [[f32; OVERSAMPLE]; PHASE_TAPS],
    ring: [f32; 2 * PHASE_TAPS],
    position: usize,
}

impl Default for TruePeakMeter {
    fn default() -> Self {
        Self::new()
    }
}

impl TruePeakMeter {
    pub fn new() -> Self {
        let mut taps = [[0.0f32; OVERSAMPLE]; PHASE_TAPS];

        for (phase_index, phase) in build_phases().iter().enumerate() {
            for (tap, coefficient) in phase.iter().enumerate() {
                taps[tap][phase_index] = *coefficient;
            }
        }

        Self {
            taps,
            ring: [0.0; 2 * PHASE_TAPS],
            position: 0,
        }
    }

    pub fn reset(&mut self) {
        self.ring = [0.0; 2 * PHASE_TAPS];
        self.position = 0;
    }

    #[inline(always)]
    pub fn next(&mut self, sample: f32) -> f32 {
        self.position = if self.position == 0 {
            PHASE_TAPS - 1
        } else {
            self.position - 1
        };
        self.ring[self.position] = sample;
        self.ring[self.position + PHASE_TAPS] = sample;

        let history = &self.ring[self.position..self.position + PHASE_TAPS];
        let mut peak = history[CENTER_LOW].abs().max(history[CENTER_HIGH].abs());
        let mut values = [0.0f32; OVERSAMPLE];

        for (&sample, coefficients) in history.iter().zip(&self.taps) {
            for (value, &coefficient) in values.iter_mut().zip(coefficients) {
                *value += sample * coefficient;
            }
        }

        for value in values {
            peak = peak.max(value.abs());
        }

        peak
    }
}

pub fn true_peak(samples: &[f32]) -> f32 {
    let mut meter = TruePeakMeter::new();

    samples
        .iter()
        .fold(0.0f32, |peak, &sample| peak.max(meter.next(sample)))
}

pub fn true_peak_interleaved(samples: &[f32], channels: usize) -> f32 {
    let channels = channels.max(1);
    let mut meters = vec![TruePeakMeter::new(); channels];
    let mut peak = 0.0f32;

    for (index, &sample) in samples.iter().enumerate() {
        peak = peak.max(meters[index % channels].next(sample));
    }

    peak
}

#[cfg(test)]
mod tests {
    use super::*;

    fn reference_step(
        phases: &[[f32; PHASE_TAPS]; OVERSAMPLE],
        history: &[f32; PHASE_TAPS],
    ) -> f32 {
        let mut peak = history[CENTER_LOW].abs().max(history[CENTER_HIGH].abs());

        for phase in phases {
            let mut value = 0.0f32;

            for (tap, coefficient) in phase.iter().enumerate() {
                value += history[tap] * coefficient;
            }

            peak = peak.max(value.abs());
        }

        peak
    }

    #[test]
    fn the_lane_parallel_meter_matches_the_phase_by_phase_detector_to_the_bit() {
        let phases = build_phases();
        let mut history = [0.0f32; PHASE_TAPS];
        let mut meter = TruePeakMeter::new();
        let mut state = 0x2545_f491_u32;

        for index in 0..20_000usize {
            state ^= state << 13;
            state ^= state >> 17;
            state ^= state << 5;
            let noise = (state as f32 / u32::MAX as f32) * 2.0 - 1.0;
            let sine = libm::sinf(index as f32 * 2.9);
            let sample = match index / 5_000 {
                0 => noise,
                1 => sine,
                2 => (sine * 3.0).clamp(-1.0, 1.0),
                _ => 0.0,
            };

            history.copy_within(0..PHASE_TAPS - 1, 1);
            history[0] = sample;

            assert_eq!(
                meter.next(sample).to_bits(),
                reference_step(&phases, &history).to_bits(),
                "sample {index}"
            );
        }

        meter.reset();
        assert_eq!(
            meter.next(0.5).to_bits(),
            reference_step(&phases, &{
                let mut fresh = [0.0f32; PHASE_TAPS];
                fresh[0] = 0.5;
                fresh
            })
            .to_bits()
        );
    }
}

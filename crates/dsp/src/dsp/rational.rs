use super::oversample::bessel_i0;

const TAPS: usize = 145;
const KAISER_BETA: f32 = 8.0;
const CUTOFF: f32 = 14_500.0 / 96_000.0;
pub const MAX_BLOCK: usize = 96;

pub const GROUP_DELAY_48K: usize = (TAPS - 1) / 4;

const UP_PHASE_TAPS: usize = TAPS.div_ceil(3);
const DOWN_PHASE_TAPS: usize = TAPS.div_ceil(2);

fn prototype() -> [f32; TAPS] {
    let mut fir = [0.0f32; TAPS];
    let center = (TAPS - 1) as f32 / 2.0;
    let normalizer = bessel_i0(KAISER_BETA);

    for (index, coefficient) in fir.iter_mut().enumerate() {
        let x = index as f32 - center;
        let sinc = if x.abs() < 1.0e-6 {
            2.0 * CUTOFF
        } else {
            libm::sinf(2.0 * core::f32::consts::PI * CUTOFF * x) / (core::f32::consts::PI * x)
        };
        let position = 2.0 * index as f32 / (TAPS - 1) as f32 - 1.0;
        let window =
            bessel_i0(KAISER_BETA * libm::sqrtf((1.0 - position * position).max(0.0))) / normalizer;

        *coefficient = sinc * window;
    }

    fir
}

fn branches<const PHASES: usize, const N: usize>() -> [[f32; N]; PHASES] {
    let fir = prototype();
    let mut phases = [[0.0f32; N]; PHASES];

    for (phase, branch) in phases.iter_mut().enumerate() {
        for (slot, coefficient) in branch.iter_mut().enumerate() {
            *coefficient = fir.get(phase + PHASES * slot).copied().unwrap_or(0.0);
        }

        let sum: f32 = branch.iter().sum();

        for coefficient in branch.iter_mut() {
            *coefficient /= sum;
        }
    }

    phases
}

pub struct Interpolator2to3 {
    phases: [[f32; UP_PHASE_TAPS]; 3],
    buffer: [f32; UP_PHASE_TAPS - 1 + MAX_BLOCK],
}

impl Default for Interpolator2to3 {
    fn default() -> Self {
        Self::new()
    }
}

impl Interpolator2to3 {
    pub fn new() -> Self {
        Self {
            phases: branches::<3, UP_PHASE_TAPS>(),
            buffer: [0.0; UP_PHASE_TAPS - 1 + MAX_BLOCK],
        }
    }

    pub fn process(&mut self, input: &[f32], output: &mut [f32]) {
        let history = UP_PHASE_TAPS - 1;
        let count = input.len();

        debug_assert!(
            count.is_multiple_of(2) && count <= MAX_BLOCK && output.len() == count * 3 / 2
        );

        self.buffer[history..history + count].copy_from_slice(input);

        for (n, sample) in output.iter_mut().enumerate() {
            let position = 2 * n;
            let phase = position % 3;
            let newest = history + (position - phase) / 3;
            let branch = &self.phases[phase];
            let mut sum = 0.0f32;

            for (slot, coefficient) in branch.iter().enumerate() {
                sum += coefficient * self.buffer[newest - slot];
            }

            *sample = sum;
        }

        self.buffer.copy_within(count..count + history, 0);
    }

    pub fn reset(&mut self) {
        self.buffer = [0.0; UP_PHASE_TAPS - 1 + MAX_BLOCK];
    }
}

pub struct Decimator3to2 {
    phases: [[f32; DOWN_PHASE_TAPS]; 2],
    buffer: [f32; DOWN_PHASE_TAPS - 1 + MAX_BLOCK],
}

impl Default for Decimator3to2 {
    fn default() -> Self {
        Self::new()
    }
}

impl Decimator3to2 {
    pub fn new() -> Self {
        Self {
            phases: branches::<2, DOWN_PHASE_TAPS>(),
            buffer: [0.0; DOWN_PHASE_TAPS - 1 + MAX_BLOCK],
        }
    }

    pub fn process(&mut self, input: &[f32], output: &mut [f32]) {
        let history = DOWN_PHASE_TAPS - 1;
        let count = input.len();

        debug_assert!(
            count.is_multiple_of(3) && count <= MAX_BLOCK && output.len() == count * 2 / 3
        );

        self.buffer[history..history + count].copy_from_slice(input);

        for (n, sample) in output.iter_mut().enumerate() {
            let position = 3 * n;
            let phase = position % 2;
            let newest = history + (position - phase) / 2;
            let branch = &self.phases[phase];
            let mut sum = 0.0f32;

            for (slot, coefficient) in branch.iter().enumerate() {
                sum += coefficient * self.buffer[newest - slot];
            }

            *sample = sum;
        }

        self.buffer.copy_within(count..count + history, 0);
    }

    pub fn reset(&mut self) {
        self.buffer = [0.0; DOWN_PHASE_TAPS - 1 + MAX_BLOCK];
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sine(frequency: f32, rate: f32, frames: usize) -> Vec<f32> {
        (0..frames)
            .map(|index| libm::sinf(core::f32::consts::TAU * frequency * index as f32 / rate))
            .collect()
    }

    fn rms(samples: &[f32]) -> f32 {
        libm::sqrtf(
            samples.iter().map(|sample| sample * sample).sum::<f32>() / samples.len() as f32,
        )
    }

    fn upsample(input: &[f32], block: usize) -> Vec<f32> {
        let mut interpolator = Interpolator2to3::new();
        let mut output = Vec::new();

        for chunk in input.chunks(block) {
            let mut out = vec![0.0f32; chunk.len() * 3 / 2];

            interpolator.process(chunk, &mut out);
            output.extend(out);
        }

        output
    }

    fn downsample(input: &[f32], block: usize) -> Vec<f32> {
        let mut decimator = Decimator3to2::new();
        let mut output = Vec::new();

        for chunk in input.chunks(block) {
            let mut out = vec![0.0f32; chunk.len() * 2 / 3];

            decimator.process(chunk, &mut out);
            output.extend(out);
        }

        output
    }

    #[test]
    fn a_passband_tone_comes_through_delayed_by_the_group_delay() {
        let input = sine(1_000.0, 32_000.0, 3_200);
        let output = upsample(&input, 16);
        let expected = sine(1_000.0, 48_000.0, output.len());
        let error: Vec<f32> = output[400..4_000]
            .iter()
            .zip(&expected[400 - GROUP_DELAY_48K..4_000 - GROUP_DELAY_48K])
            .map(|(out, reference)| out - reference)
            .collect();

        assert!(rms(&error) < 1.0e-3, "error {}", rms(&error));
    }

    #[test]
    fn content_above_the_32k_nyquist_is_removed_before_decimation() {
        let output = downsample(&sine(20_000.0, 48_000.0, 4_800), 48);

        assert!(
            rms(&output[200..]) < 3.0e-4,
            "alias {}",
            rms(&output[200..])
        );
    }

    #[test]
    fn a_round_trip_keeps_the_tone_and_any_block_cut_gives_the_same_samples() {
        let input = sine(2_000.0, 48_000.0, 4_800);
        let down = downsample(&input, 48);
        let round = upsample(&down, 32);
        let error: Vec<f32> = round[400..4_400]
            .iter()
            .zip(&input[400 - 2 * GROUP_DELAY_48K..4_400 - 2 * GROUP_DELAY_48K])
            .map(|(out, reference)| out - reference)
            .collect();

        assert!(rms(&error) < 2.0e-3, "round trip error {}", rms(&error));
        assert_eq!(upsample(&down, 2), upsample(&down, 32));
        assert_eq!(downsample(&input, 3), downsample(&input, 96));
    }
}

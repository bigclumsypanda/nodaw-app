use std::sync::Arc;

use crate::sampler::wav::SampleData;

const LEVELS: usize = 4;
pub const MAX_SPEED: f64 = 16.0;
const DECIMATION_TAPS: usize = 31;

#[inline(always)]
pub fn catmull_rom(p0: f32, p1: f32, p2: f32, p3: f32, fraction: f32) -> f32 {
    let a = -0.5 * p0 + 1.5 * p1 - 1.5 * p2 + 0.5 * p3;
    let b = p0 - 2.5 * p1 + 2.0 * p2 - 0.5 * p3;
    let c = -0.5 * p0 + 0.5 * p2;

    ((a * fraction + b) * fraction + c) * fraction + p1
}

pub struct VarispeedSource {
    levels: Vec<Arc<SampleData>>,
}

impl VarispeedSource {
    pub fn new(data: Arc<SampleData>) -> Self {
        // Built here so a first fast read never builds the sinc table on the audio thread.
        sinc_table();

        let mut levels = Vec::with_capacity(LEVELS + 1);
        let mut previous = data;

        for _ in 0..LEVELS {
            let next = Arc::new(decimate(&previous));

            levels.push(previous);
            previous = next;
        }

        levels.push(previous);

        Self { levels }
    }

    pub fn frames(&self) -> usize {
        self.levels[0].frames
    }

    #[inline]
    pub fn read(&self, position: f64, speed: f64) -> (f32, f32) {
        let rate = speed.abs().min(MAX_SPEED);

        if rate <= 1.0 {
            return read_level(&self.levels[0], position);
        }

        let level = (libm::log2(rate) as usize).min(LEVELS);
        let scale = (1u32 << level) as f64;
        let cutoff = (scale / rate).clamp(0.5, 1.0);

        read_sinc(&self.levels[level], position / scale, cutoff)
    }
}

const SINC_HALF: usize = 12;
const SINC_STEPS: usize = 256;

fn sinc_table() -> &'static [f32] {
    static TABLE: std::sync::OnceLock<Vec<f32>> = std::sync::OnceLock::new();

    TABLE.get_or_init(|| {
        (0..=SINC_HALF * SINC_STEPS + 1)
            .map(|index| {
                let t = index as f64 / SINC_STEPS as f64;
                let sinc = if t == 0.0 {
                    1.0
                } else {
                    libm::sin(core::f64::consts::PI * t) / (core::f64::consts::PI * t)
                };
                let x = (t / SINC_HALF as f64).min(1.0);
                let window = 0.42
                    + 0.5 * libm::cos(core::f64::consts::PI * x)
                    + 0.08 * libm::cos(2.0 * core::f64::consts::PI * x);

                (sinc * window) as f32
            })
            .collect()
    })
}

#[inline]
fn read_sinc(data: &SampleData, position: f64, cutoff: f64) -> (f32, f32) {
    if position < -(SINC_HALF as f64) * 2.0
        || position >= data.frames as f64 + SINC_HALF as f64 * 2.0
    {
        return (0.0, 0.0);
    }

    let table = sinc_table();
    let channels = usize::from(data.channels.max(1));
    let radius = (SINC_HALF as f64 / cutoff) as isize + 1;
    let base = libm::floor(position) as isize;
    let (mut left, mut right, mut weights) = (0.0f32, 0.0f32, 0.0f32);

    for index in base - radius + 1..=base + radius {
        let distance = ((position - index as f64) * cutoff).abs();

        if distance >= SINC_HALF as f64 {
            continue;
        }

        let place = distance * SINC_STEPS as f64;
        let at = place as usize;
        let fraction = (place - at as f64) as f32;
        let weight = table[at] + (table[at + 1] - table[at]) * fraction;

        weights += weight;

        if index < 0 || index as usize >= data.frames {
            continue;
        }

        let frame = index as usize * channels;

        left += data.data[frame] * weight;
        right += data.data[frame + channels.min(2) - 1] * weight;
    }

    if weights <= 0.0 {
        return (0.0, 0.0);
    }

    (left / weights, right / weights)
}

#[inline(always)]
fn read_level(data: &SampleData, position: f64) -> (f32, f32) {
    if position < -1.0 || position >= data.frames as f64 + 1.0 {
        return (0.0, 0.0);
    }

    let left = data.read(position, 0);
    let right = if data.channels > 1 {
        data.read(position, 1)
    } else {
        left
    };

    (left, right)
}

fn decimate(data: &SampleData) -> SampleData {
    let channels = usize::from(data.channels.max(1));
    let taps = half_band_taps();
    let frames = data.frames.div_ceil(2);
    let mut out = vec![0.0f32; frames * channels];
    let half = DECIMATION_TAPS as isize / 2;

    for frame in 0..frames {
        let centre = (frame * 2) as isize;

        for channel in 0..channels {
            let mut sum = 0.0f32;

            for (tap, weight) in taps.iter().enumerate() {
                let source = centre + tap as isize - half;

                if source >= 0 && (source as usize) < data.frames {
                    sum += data.data[source as usize * channels + channel] * weight;
                }
            }

            out[frame * channels + channel] = sum;
        }
    }

    SampleData {
        channels: data.channels,
        frames,
        data: out,
    }
}

fn half_band_taps() -> [f32; DECIMATION_TAPS] {
    let mut taps = [0.0f32; DECIMATION_TAPS];
    let middle = (DECIMATION_TAPS / 2) as f64;
    let mut sum = 0.0f64;

    for (index, tap) in taps.iter_mut().enumerate() {
        let x = index as f64 - middle;
        let sinc = if x == 0.0 {
            0.5
        } else {
            libm::sin(core::f64::consts::PI * 0.5 * x) / (core::f64::consts::PI * x)
        };
        let phase = 2.0 * core::f64::consts::PI * index as f64 / (DECIMATION_TAPS - 1) as f64;
        let window = 0.42 - 0.5 * libm::cos(phase) + 0.08 * libm::cos(2.0 * phase);
        let value = sinc * window;

        sum += value;
        *tap = value as f32;
    }

    for tap in &mut taps {
        *tap = (*tap as f64 / sum) as f32;
    }

    taps
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sine(frequency: f64, frames: usize) -> Arc<SampleData> {
        let data = (0..frames)
            .map(|frame| {
                libm::sin(2.0 * core::f64::consts::PI * frequency * frame as f64 / 48_000.0) as f32
            })
            .collect();

        Arc::new(SampleData {
            channels: 1,
            frames,
            data,
        })
    }

    #[test]
    fn a_read_at_whole_frames_and_normal_speed_returns_the_recording() {
        let data = sine(440.0, 4_800);
        let source = VarispeedSource::new(Arc::clone(&data));

        for frame in [0usize, 17, 2_400, 4_799] {
            assert_eq!(
                source.read(frame as f64, 1.0),
                (data.data[frame], data.data[frame])
            );
        }

        assert_eq!(source.read(-3.0, 1.0), (0.0, 0.0));
        assert_eq!(source.read(5_000.0, -1.0), (0.0, 0.0));
    }

    fn read_energy(frequency: f64, speed: f64) -> f32 {
        let source = VarispeedSource::new(sine(frequency, 96_000));

        (0..4_000)
            .map(|frame| source.read(4_000.0 + frame as f64 * speed, speed).0.powi(2))
            .sum::<f32>()
            / 4_000.0
    }

    #[test]
    fn every_speed_keeps_what_would_fold_out_and_what_fits_in() {
        for speed in [1.5f64, 2.0, 3.0, 4.0, 6.0, 10.0, 16.0] {
            let folding = 36_000.0 / speed;
            let fitting = 9_600.0 / speed;

            if folding < 24_000.0 {
                assert!(
                    read_energy(folding, speed) < 1.0e-3,
                    "{folding} Hz at {speed}x aliases"
                );
            }

            assert!(
                (read_energy(fitting, speed) - 0.5).abs() < 0.06,
                "{fitting} Hz at {speed}x loses level"
            );
        }
    }

    #[test]
    fn a_fast_read_keeps_the_top_octave_out() {
        let source = VarispeedSource::new(sine(18_000.0, 48_000));
        let energy: f32 = (0..4_000)
            .map(|frame| source.read(1_000.0 + frame as f64 * 4.0, 4.0).0.powi(2))
            .sum::<f32>()
            / 4_000.0;

        assert!(energy < 1.0e-3, "aliased energy {energy}");
    }

    #[test]
    fn the_copies_keep_low_frequencies_at_their_level() {
        let source = VarispeedSource::new(sine(200.0, 48_000));
        let peak = (0..4_000)
            .map(|frame| source.read(1_000.0 + frame as f64 * 8.0, 8.0).0.abs())
            .fold(0.0f32, f32::max);

        assert!((peak - 1.0).abs() < 0.05, "peak {peak}");
    }
}

// Port of Beat This! (`final0`, CPJKU, MIT) log-mel front end and "minimal" post-processing.

use ort::session::Session;
use ort::value::Tensor;

use super::stft::Stft;
use super::{checkpoint, onnx_error, AnalysisError, Control};

pub const SAMPLE_RATE: u32 = 22_050;
pub const FPS: f64 = 50.0;

const N_FFT: usize = 1024;
const HOP: usize = 441;
const MEL_BANDS: usize = 128;
const MIN_HZ: f64 = 30.0;
const MAX_HZ: f64 = 11_000.0;
const LOG_MULTIPLIER: f32 = 1000.0;
const CHUNK: usize = 1500;
const BORDER: usize = 6;
const PEAK_RADIUS: usize = 3;

#[derive(Debug, Clone, Default, PartialEq)]
pub struct BeatTimes {
    pub beats: Vec<f64>,
    pub downbeats: Vec<f64>,
}

pub struct BeatTracker {
    session: Session,
    mel: LogMel,
}

impl BeatTracker {
    pub fn new(session: Session) -> Self {
        Self {
            session,
            mel: LogMel::new(),
        }
    }

    pub fn track(
        &mut self,
        mono: &[f32],
        control: &mut Control,
    ) -> Result<BeatTimes, AnalysisError> {
        let spect = self.mel.compute(mono);
        let frames = spect.len() / MEL_BANDS;
        let (beat, downbeat) = self.logits(&spect, frames, control)?;

        Ok(postprocess(&beat, &downbeat))
    }

    fn logits(
        &mut self,
        spect: &[f32],
        frames: usize,
        control: &mut Control,
    ) -> Result<(Vec<f32>, Vec<f32>), AnalysisError> {
        let starts = chunk_starts(frames);
        let mut beat = vec![-1000.0f32; frames];
        let mut downbeat = vec![-1000.0f32; frames];
        let mut written = vec![false; frames];

        for (done, &start) in starts.iter().enumerate() {
            checkpoint(control)?;

            let from = start.max(0) as usize;
            let to = ((start + CHUNK as isize) as usize).min(frames);
            let left = (-start).max(0) as usize;
            let right =
                (start + CHUNK as isize - frames as isize).clamp(0, BORDER as isize) as usize;
            let length = left + (to - from) + right;
            let mut input = vec![0.0f32; length * MEL_BANDS];

            input[left * MEL_BANDS..(left + to - from) * MEL_BANDS]
                .copy_from_slice(&spect[from * MEL_BANDS..to * MEL_BANDS]);

            let tensor =
                Tensor::from_array(([1usize, length, MEL_BANDS], input)).map_err(onnx_error)?;
            let outputs = self
                .session
                .run(ort::inputs!["spect" => tensor])
                .map_err(onnx_error)?;
            let (_, chunk_beat) = outputs["beat"]
                .try_extract_tensor::<f32>()
                .map_err(onnx_error)?;
            let (_, chunk_downbeat) = outputs["downbeat"]
                .try_extract_tensor::<f32>()
                .map_err(onnx_error)?;

            for index in BORDER..length.saturating_sub(BORDER) {
                let position = start + index as isize;

                if position < 0 || position >= frames as isize || written[position as usize] {
                    continue;
                }

                let position = position as usize;

                beat[position] = chunk_beat[index];
                downbeat[position] = chunk_downbeat[index];
                written[position] = true;
            }

            control.progress((done + 1) as f32 / starts.len() as f32);
        }

        Ok((beat, downbeat))
    }
}

fn chunk_starts(frames: usize) -> Vec<isize> {
    let step = CHUNK - 2 * BORDER;
    let mut starts: Vec<isize> = (0..)
        .map(|index: isize| -(BORDER as isize) + index * step as isize)
        .take_while(|start| *start < frames as isize - BORDER as isize)
        .collect();

    if starts.is_empty() {
        starts.push(-(BORDER as isize));
    }

    if frames > step {
        let last = starts.len() - 1;

        starts[last] = frames as isize - (CHUNK - BORDER) as isize;
    }

    starts
}

pub fn postprocess(beat: &[f32], downbeat: &[f32]) -> BeatTimes {
    let beats: Vec<f64> = deduplicate(&peaks(beat))
        .iter()
        .map(|frame| frame / FPS)
        .collect();
    let mut downbeats: Vec<f64> = deduplicate(&peaks(downbeat))
        .iter()
        .map(|frame| frame / FPS)
        .collect();

    if !beats.is_empty() {
        for time in downbeats.iter_mut() {
            *time = nearest(&beats, *time);
        }
    }

    downbeats.sort_by(f64::total_cmp);
    downbeats.dedup();

    BeatTimes { beats, downbeats }
}

fn peaks(logits: &[f32]) -> Vec<usize> {
    (0..logits.len())
        .filter(|&frame| {
            let from = frame.saturating_sub(PEAK_RADIUS);
            let to = (frame + PEAK_RADIUS + 1).min(logits.len());
            let maximum = logits[from..to]
                .iter()
                .copied()
                .fold(f32::NEG_INFINITY, f32::max);

            logits[frame] > 0.0 && logits[frame] == maximum
        })
        .collect()
}

fn deduplicate(peaks: &[usize]) -> Vec<f64> {
    let mut result = Vec::new();
    let mut iter = peaks.iter();
    let Some(&first) = iter.next() else {
        return result;
    };
    let mut mean = first as f64;
    let mut count = 1.0;

    for &next in iter {
        if next as f64 - mean <= 1.0 {
            count += 1.0;
            mean += (next as f64 - mean) / count;
        } else {
            result.push(mean);
            mean = next as f64;
            count = 1.0;
        }
    }

    result.push(mean);

    result
}

fn nearest(sorted: &[f64], time: f64) -> f64 {
    sorted
        .iter()
        .copied()
        .min_by(|left, right| (left - time).abs().total_cmp(&(right - time).abs()))
        .unwrap_or(time)
}

struct LogMel {
    stft: Stft,
    filters: Vec<Vec<(usize, f32)>>,
}

impl LogMel {
    fn new() -> Self {
        Self {
            stft: Stft::hann(N_FFT, HOP, true),
            filters: slaney_filters(N_FFT / 2 + 1, SAMPLE_RATE, MIN_HZ, MAX_HZ, MEL_BANDS),
        }
    }

    fn compute(&self, mono: &[f32]) -> Vec<f32> {
        let spectrum = self.stft.forward(mono);
        let mut out = Vec::with_capacity(spectrum.frames * MEL_BANDS);
        let mut magnitude = vec![0.0f32; spectrum.bins];

        for frame in 0..spectrum.frames {
            for (value, bin) in magnitude.iter_mut().zip(spectrum.frame(frame)) {
                *value = bin.norm();
            }

            for filter in &self.filters {
                let energy: f32 = filter
                    .iter()
                    .map(|&(bin, weight)| weight * magnitude[bin])
                    .sum();

                out.push((LOG_MULTIPLIER * energy).ln_1p());
            }
        }

        out
    }
}

pub fn slaney_filters(
    bins: usize,
    sample_rate: u32,
    min_hz: f64,
    max_hz: f64,
    bands: usize,
) -> Vec<Vec<(usize, f32)>> {
    let nyquist = f64::from(sample_rate / 2);
    let all: Vec<f64> = (0..bins)
        .map(|bin| nyquist * bin as f64 / (bins - 1) as f64)
        .collect();
    let (low, high) = (hz_to_mel(min_hz), hz_to_mel(max_hz));
    let points: Vec<f64> = (0..bands + 2)
        .map(|index| mel_to_hz(low + (high - low) * index as f64 / (bands + 1) as f64))
        .collect();

    (0..bands)
        .map(|band| {
            all.iter()
                .enumerate()
                .filter_map(|(bin, &frequency)| {
                    let down = (frequency - points[band]) / (points[band + 1] - points[band]);
                    let up = (points[band + 2] - frequency) / (points[band + 2] - points[band + 1]);
                    let weight = down.min(up).max(0.0);

                    (weight > 0.0).then_some((bin, weight as f32))
                })
                .collect()
        })
        .collect()
}

const SLANEY_STEP: f64 = 200.0 / 3.0;
const SLANEY_LOG_HZ: f64 = 1000.0;

fn slaney_log_step() -> f64 {
    6.4f64.ln() / 27.0
}

pub fn hz_to_mel(hz: f64) -> f64 {
    if hz < SLANEY_LOG_HZ {
        return hz / SLANEY_STEP;
    }

    SLANEY_LOG_HZ / SLANEY_STEP + (hz / SLANEY_LOG_HZ).ln() / slaney_log_step()
}

pub fn mel_to_hz(mel: f64) -> f64 {
    let log_mel = SLANEY_LOG_HZ / SLANEY_STEP;

    if mel < log_mel {
        return mel * SLANEY_STEP;
    }

    SLANEY_LOG_HZ * (slaney_log_step() * (mel - log_mel)).exp()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chunks_cover_the_piece_with_borders() {
        assert_eq!(chunk_starts(700), vec![-6]);
        assert_eq!(chunk_starts(3000), vec![-6, 1482, 1506]);
    }

    #[test]
    fn peaks_above_half_probability_become_beats_and_downbeats_snap() {
        let mut beat = vec![-5.0f32; 200];
        let mut downbeat = vec![-5.0f32; 200];

        for frame in (10..200).step_by(25) {
            beat[frame] = 3.0;
            beat[frame + 1] = 3.0;
        }

        downbeat[62] = 2.0;
        let times = postprocess(&beat, &downbeat);

        assert_eq!(times.beats.len(), 8);
        assert!((times.beats[0] - 10.5 / FPS).abs() < 1e-9);
        assert_eq!(times.downbeats, vec![60.5 / FPS]);
    }

    #[test]
    fn slaney_scale_round_trips_and_is_linear_below_1_khz() {
        assert!((hz_to_mel(500.0) - 7.5).abs() < 1e-9);
        assert!((mel_to_hz(hz_to_mel(4321.0)) - 4321.0).abs() < 1e-6);
        assert_eq!(slaney_filters(513, 22_050, 30.0, 11_000.0, 128).len(), 128);
    }
}

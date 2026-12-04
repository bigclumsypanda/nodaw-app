use ort::session::Session;
use ort::value::Tensor;

use super::stft::{reflect, Spectrogram, Stft};
use super::{checkpoint, onnx_error, AnalysisError, Control};

pub const SAMPLE_RATE: u32 = 44_100;
pub const SOURCES: [&str; 4] = ["drums", "bass", "other", "vocals"];

const SEGMENT: usize = 343_980;
const OVERLAP: f64 = 0.25;
const N_FFT: usize = 4096;
const HOP: usize = 1024;
const BINS: usize = N_FFT / 2;

pub struct Stems {
    pub stems: [Vec<f32>; 4],
}

impl Stems {
    pub fn get(&self, name: &str) -> Option<&[f32]> {
        SOURCES
            .iter()
            .position(|source| *source == name)
            .map(|index| self.stems[index].as_slice())
    }
}

pub struct Separator {
    session: Session,
    stft: Stft,
}

impl Separator {
    pub fn new(session: Session) -> Self {
        Self {
            session,
            stft: Stft::hann(N_FFT, HOP, true),
        }
    }

    pub fn separate(
        &mut self,
        stereo: &[f32],
        control: &mut Control,
    ) -> Result<Stems, AnalysisError> {
        let length = stereo.len() / 2;
        let (left, right, mean, std) = normalized_channels(stereo);
        let stride = ((1.0 - OVERLAP) * SEGMENT as f64) as usize;
        let weight = transition_weight();
        let offsets: Vec<usize> = (0..length).step_by(stride.max(1)).collect();
        let mut stems: [Vec<f32>; 4] = std::array::from_fn(|_| vec![0.0f32; 2 * length]);
        let mut total = vec![0.0f32; length];

        for (done, &offset) in offsets.iter().enumerate() {
            checkpoint(control)?;

            let chunk_length = SEGMENT.min(length - offset);
            let start = offset as isize - ((SEGMENT - chunk_length) / 2) as isize;
            let segment = [padded_segment(&left, start), padded_segment(&right, start)];
            let estimates = self.run_segment(&segment)?;
            let trim = (SEGMENT - chunk_length) / 2;

            for (stem, estimate) in stems.iter_mut().zip(&estimates) {
                for channel in 0..2 {
                    let values = &estimate[channel][trim..trim + chunk_length];

                    for (index, (value, w)) in values.iter().zip(&weight).enumerate() {
                        stem[2 * (offset + index) + channel] += w * value;
                    }
                }
            }

            for (sum, w) in total[offset..offset + chunk_length].iter_mut().zip(&weight) {
                *sum += w;
            }

            control.progress((done + 1) as f32 / offsets.len() as f32);
        }

        for stem in &mut stems {
            for (frame, sum) in stem.chunks_exact_mut(2).zip(&total) {
                frame[0] = frame[0] / sum * std + mean;
                frame[1] = frame[1] / sum * std + mean;
            }
        }

        Ok(Stems { stems })
    }

    fn run_segment(
        &mut self,
        segment: &[Vec<f32>; 2],
    ) -> Result<Vec<[Vec<f32>; 2]>, AnalysisError> {
        let frames = SEGMENT.div_ceil(HOP);
        let mut spec = vec![0.0f32; 4 * BINS * frames];

        for (channel, signal) in segment.iter().enumerate() {
            let spectrum = self.demucs_spec(signal, frames);

            for frame in 0..frames {
                for bin in 0..BINS {
                    let value = spectrum.frame(frame + 2)[bin];

                    spec[((2 * channel) * BINS + bin) * frames + frame] = value.re;
                    spec[((2 * channel + 1) * BINS + bin) * frames + frame] = value.im;
                }
            }
        }

        let mut mix = Vec::with_capacity(2 * SEGMENT);

        mix.extend_from_slice(&segment[0]);
        mix.extend_from_slice(&segment[1]);

        let mix = Tensor::from_array(([1usize, 2, SEGMENT], mix)).map_err(onnx_error)?;
        let spec = Tensor::from_array(([1usize, 4, BINS, frames], spec)).map_err(onnx_error)?;
        let Self { session, stft } = self;
        let outputs = session
            .run(ort::inputs!["mix" => mix, "spec" => spec])
            .map_err(onnx_error)?;
        let (_, spec_out) = outputs["spec_out"]
            .try_extract_tensor::<f32>()
            .map_err(onnx_error)?;
        let (_, time_out) = outputs["time_out"]
            .try_extract_tensor::<f32>()
            .map_err(onnx_error)?;
        let mut estimates = Vec::with_capacity(SOURCES.len());

        for source in 0..SOURCES.len() {
            let mut channels: [Vec<f32>; 2] = [Vec::new(), Vec::new()];

            for (channel, out) in channels.iter_mut().enumerate() {
                let base = (source * 4 + 2 * channel) * BINS * frames;
                let real = &spec_out[base..base + BINS * frames];
                let imaginary = &spec_out[base + BINS * frames..base + 2 * BINS * frames];
                let mut waveform = demucs_ispec(stft, real, imaginary, frames);
                let time = &time_out
                    [(source * 2 + channel) * SEGMENT..(source * 2 + channel + 1) * SEGMENT];

                for (sample, value) in waveform.iter_mut().zip(time) {
                    *sample += value;
                }

                *out = waveform;
            }

            estimates.push(channels);
        }

        Ok(estimates)
    }

    fn demucs_spec(&self, signal: &[f32], frames: usize) -> Spectrogram {
        let pad = HOP / 2 * 3;
        let right = pad + frames * HOP - signal.len();
        let padded: Vec<f32> = (0..signal.len() + pad + right)
            .map(|index| reflect(signal, index as isize - pad as isize))
            .collect();

        self.stft.forward(&padded)
    }
}

fn demucs_ispec(stft: &Stft, real: &[f32], imaginary: &[f32], frames: usize) -> Vec<f32> {
    let pad = HOP / 2 * 3;
    let padded_length = HOP * SEGMENT.div_ceil(HOP) + 2 * pad;
    let mut spectrum = Spectrogram::zeros(frames + 4, BINS + 1);

    for frame in 0..frames {
        let row = spectrum.frame_mut(frame + 2);

        for bin in 0..BINS {
            row[bin].re = real[bin * frames + frame];
            row[bin].im = imaginary[bin * frames + frame];
        }
    }

    let waveform = stft.inverse(&spectrum, padded_length);

    waveform[pad..pad + SEGMENT].to_vec()
}

fn normalized_channels(stereo: &[f32]) -> (Vec<f32>, Vec<f32>, f32, f32) {
    let frames = stereo.len() / 2;
    let mono: Vec<f64> = stereo
        .chunks_exact(2)
        .map(|frame| 0.5 * (f64::from(frame[0]) + f64::from(frame[1])))
        .collect();
    let mean = mono.iter().sum::<f64>() / frames.max(1) as f64;
    let variance = mono.iter().map(|value| (value - mean).powi(2)).sum::<f64>()
        / frames.saturating_sub(1).max(1) as f64;
    let std = variance.sqrt().max(1e-8);
    let channel = |index: usize| -> Vec<f32> {
        stereo
            .chunks_exact(2)
            .map(|frame| ((f64::from(frame[index]) - mean) / std) as f32)
            .collect()
    };

    (channel(0), channel(1), mean as f32, std as f32)
}

fn padded_segment(signal: &[f32], start: isize) -> Vec<f32> {
    (0..SEGMENT)
        .map(|index| {
            let position = start + index as isize;

            if position < 0 || position >= signal.len() as isize {
                0.0
            } else {
                signal[position as usize]
            }
        })
        .collect()
}

fn transition_weight() -> Vec<f32> {
    let half = SEGMENT / 2;
    let peak = half.max(SEGMENT - half) as f32;

    (1..=half)
        .chain((1..=SEGMENT - half).rev())
        .map(|value| value as f32 / peak)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn transition_weights_rise_and_fall_to_one() {
        let weight = transition_weight();

        assert_eq!(weight.len(), SEGMENT);
        assert!((weight[SEGMENT / 2 - 1] - 1.0).abs() < 1e-6);
        assert!(weight[0] > 0.0 && weight[0] < 1e-4);
        assert!(weight[SEGMENT - 1] > 0.0 && weight[SEGMENT - 1] < 1e-4);
    }

    #[test]
    fn segments_take_context_and_pad_outside_the_song() {
        let signal: Vec<f32> = (0..10).map(|value| value as f32 + 1.0).collect();
        let segment = padded_segment(&signal, -2);

        assert_eq!(&segment[..4], &[0.0, 0.0, 1.0, 2.0]);
        assert_eq!(segment[12], 0.0);
    }
}

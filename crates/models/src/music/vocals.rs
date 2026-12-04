use std::path::Path;

use ort::session::Session;
use ort::value::Tensor;
use rustfft::num_complex::Complex32;
use serde::Deserialize;

use super::stft::{Spectrogram, Stft};
use super::{checkpoint, onnx_error, AnalysisError, Control};

#[derive(Debug, Clone)]
pub struct VocalSeparationFiles {
    pub runtime: std::path::PathBuf,
    pub separation: std::path::PathBuf,
    pub config: std::path::PathBuf,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Config {
    sample_rate: u32,
    chunk_size: usize,
    num_overlap: usize,
    n_fft: usize,
    hop_length: usize,
    win_length: usize,
    zero_dc: bool,
}

pub struct VocalSeparator {
    session: Session,
    config: Config,
    stft: Stft,
}

impl VocalSeparator {
    pub fn load(files: &VocalSeparationFiles, threads: usize) -> Result<Self, String> {
        crate::onnx::init_runtime(&files.runtime)?;

        let config = read_config(&files.config)?;

        Ok(Self {
            session: crate::onnx::lean_session(&files.separation, threads)?,
            stft: Stft::hann(config.n_fft, config.hop_length, false),
            config,
        })
    }

    pub fn sample_rate(&self) -> u32 {
        self.config.sample_rate
    }

    pub fn separate(
        &mut self,
        stereo: &[f32],
        control: &mut Control,
    ) -> Result<Vec<f32>, AnalysisError> {
        let config = self.config.clone();

        demix(&config, stereo, control, |parts| self.run_chunk(parts))
    }

    fn run_chunk(&mut self, parts: &[Vec<f32>; 2]) -> Result<[Vec<f32>; 2], AnalysisError> {
        let spectra = [self.stft.forward(&parts[0]), self.stft.forward(&parts[1])];
        let (frames, bins) = (spectra[0].frames, spectra[0].bins);
        let mut packed = vec![0.0f32; 2 * bins * frames * 2];

        for (channel, spectrum) in spectra.iter().enumerate() {
            for frame in 0..frames {
                for (bin, value) in spectrum.frame(frame).iter().enumerate() {
                    let at = ((2 * bin + channel) * frames + frame) * 2;

                    packed[at] = value.re;
                    packed[at + 1] = value.im;
                }
            }
        }

        let input =
            Tensor::from_array(([1usize, 2 * bins, frames, 2], packed)).map_err(onnx_error)?;
        let outputs = self
            .session
            .run(ort::inputs!["stft" => input])
            .map_err(onnx_error)?;
        let (_, mask) = outputs["mask"]
            .try_extract_tensor::<f32>()
            .map_err(onnx_error)?;
        let mut vocals: [Vec<f32>; 2] = [Vec::new(), Vec::new()];

        for (channel, spectrum) in spectra.iter().enumerate() {
            let mut masked = Spectrogram::zeros(frames, bins);

            for frame in 0..frames {
                for (bin, value) in spectrum.frame(frame).iter().enumerate() {
                    let at = ((2 * bin + channel) * frames + frame) * 2;
                    let factor = Complex32::new(mask[at], mask[at + 1]);

                    masked.frame_mut(frame)[bin] = if bin == 0 && self.config.zero_dc {
                        Complex32::new(0.0, 0.0)
                    } else {
                        value * factor
                    };
                }
            }

            vocals[channel] = self.stft.inverse(&masked, parts[channel].len());
        }

        Ok(vocals)
    }
}

fn demix(
    config: &Config,
    stereo: &[f32],
    control: &mut Control,
    mut separate: impl FnMut(&[Vec<f32>; 2]) -> Result<[Vec<f32>; 2], AnalysisError>,
) -> Result<Vec<f32>, AnalysisError> {
    let length = stereo.len() / 2;
    let chunk = config.chunk_size;
    let step = chunk / config.num_overlap.max(1);
    let fade = chunk / 10;
    let border = chunk - step;
    let padded_by = if length > 2 * border && border > 0 {
        border
    } else {
        0
    };
    let channels: [Vec<f32>; 2] =
        std::array::from_fn(|channel| reflect_pad(stereo, channel, padded_by));
    let total = channels[0].len();
    let starts: Vec<usize> = (0..total).step_by(step.max(1)).collect();
    let window = fade_window(chunk, fade);
    let mut sums: [Vec<f32>; 2] = [vec![0.0; total], vec![0.0; total]];
    let mut counter = vec![0.0f32; total];

    for (done, &start) in starts.iter().enumerate() {
        checkpoint(control)?;

        let part_length = chunk.min(total - start);
        let reflect = part_length > chunk / 2;
        let parts: [Vec<f32>; 2] =
            std::array::from_fn(|channel| chunk_of(&channels[channel], start, chunk, reflect));
        let vocals = separate(&parts)?;
        let mut chunk_window = window.clone();

        if start == 0 {
            chunk_window[..fade].fill(1.0);
        } else if start + step >= total {
            chunk_window[chunk - fade..].fill(1.0);
        }

        for channel in 0..2 {
            for index in 0..part_length {
                sums[channel][start + index] += vocals[channel][index] * chunk_window[index];
            }
        }

        for index in 0..part_length {
            counter[start + index] += chunk_window[index];
        }

        control.progress((done + 1) as f32 / starts.len() as f32);
    }

    let mut out = Vec::with_capacity(2 * length);

    for index in padded_by..padded_by + length {
        for sum in &sums {
            out.push(sum[index] / counter[index].max(1e-8));
        }
    }

    Ok(out)
}

fn read_config(path: &Path) -> Result<Config, String> {
    let text = std::fs::read_to_string(path)
        .map_err(|error| format!("cannot read {}: {error}", path.display()))?;
    let config: Config = serde_json::from_str(&text)
        .map_err(|error| format!("invalid vocal separation config: {error}"))?;

    if config.win_length != config.n_fft || config.chunk_size == 0 || config.num_overlap == 0 {
        return Err("the vocal separation config does not match the graph".into());
    }

    Ok(config)
}

fn reflect_pad(stereo: &[f32], channel: usize, border: usize) -> Vec<f32> {
    let signal: Vec<f32> = stereo.chunks_exact(2).map(|frame| frame[channel]).collect();

    (0..signal.len() + 2 * border)
        .map(|index| super::stft::reflect(&signal, index as isize - border as isize))
        .collect()
}

fn chunk_of(signal: &[f32], start: usize, chunk: usize, reflect: bool) -> Vec<f32> {
    let part = &signal[start..(start + chunk).min(signal.len())];

    (0..chunk)
        .map(|index| {
            if index < part.len() {
                part[index]
            } else if reflect {
                super::stft::reflect(part, index as isize)
            } else {
                0.0
            }
        })
        .collect()
}

fn fade_window(size: usize, fade: usize) -> Vec<f32> {
    let mut window = vec![1.0f32; size];
    let ramp = |index: usize| index as f32 / (fade.max(2) - 1) as f32;

    for index in 0..fade {
        window[index] = ramp(index);
        window[size - fade + index] = 1.0 - ramp(index);
    }

    window
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_fade_matches_torch_linspace() {
        let window = fade_window(10, 3);

        assert_eq!(
            window,
            vec![0.0, 0.5, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 0.5, 0.0]
        );
    }

    #[test]
    fn short_parts_reflect_long_ones_and_zero_tiny_ones() {
        let signal = [1.0, 2.0, 3.0, 4.0];

        assert_eq!(chunk_of(&signal, 1, 5, true), vec![2.0, 3.0, 4.0, 3.0, 2.0]);
        assert_eq!(
            chunk_of(&signal, 3, 5, false),
            vec![4.0, 0.0, 0.0, 0.0, 0.0]
        );
    }

    #[test]
    fn overlapping_chunks_add_up_without_dips() {
        let config = Config {
            sample_rate: 44_100,
            chunk_size: 8000,
            num_overlap: 2,
            n_fft: 2048,
            hop_length: 441,
            win_length: 2048,
            zero_dc: true,
        };
        let stereo: Vec<f32> = (0..30_011)
            .flat_map(|n| {
                let value = (n as f32 * 0.05).sin() * 0.5;

                [value, -value]
            })
            .collect();
        let cancel = std::sync::atomic::AtomicBool::new(false);
        let mut control = Control::new(&cancel, |_| {});
        let out = demix(&config, &stereo, &mut control, |parts| Ok(parts.clone())).expect("demix");
        let error = stereo
            .iter()
            .zip(&out)
            .map(|(left, right)| (left - right).abs())
            .fold(0.0f32, f32::max);

        assert_eq!(out.len(), stereo.len());
        assert!(error < 1e-5, "largest dip {error}");
    }

    #[test]
    fn an_identity_mask_restores_the_chunk() {
        let stft = Stft::hann(2048, 441, false);
        let signal: Vec<f32> = (0..20_000)
            .map(|n| (n as f32 * 0.013).sin() * 0.4)
            .collect();
        let restored = stft.inverse(&stft.forward(&signal), signal.len());
        let error = signal
            .iter()
            .zip(&restored)
            .map(|(left, right)| (left - right).abs())
            .fold(0.0f32, f32::max);

        assert!(error < 2e-5, "round trip error {error}");
    }
}

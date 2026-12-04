mod mel;
mod scores;

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

use ort::session::Session;
use ort::value::Tensor;
use tokenizers::Tokenizer;

pub use mel::ClapMel;
pub use scores::{Aesthetics, PerceptualScores, Similarity};

pub const INPUT_SAMPLE_RATE: u32 = 48_000;
pub const MIN_SECONDS: f64 = 0.5;
pub const MAX_DESCRIPTIONS: usize = 32;

const AESTHETICS_RATE: u32 = 16_000;
const AESTHETICS_WINDOW: usize = 160_000;
const AXES: [&str; 4] = ["CE", "CU", "PC", "PQ"];
const THREADS: usize = 4;

#[derive(Debug, Clone)]
pub struct PerceptionFiles {
    pub runtime: PathBuf,
    pub aesthetics: PathBuf,
    pub aesthetics_config: PathBuf,
    pub clap_audio: PathBuf,
    pub clap_text: PathBuf,
    pub clap_tokenizer: PathBuf,
}

pub struct PerceptionModels {
    aesthetics: Session,
    normalize: [(f32, f32); 4],
    clap_audio: Session,
    clap_text: Session,
    tokenizer: Tokenizer,
    mel: ClapMel,
}

#[derive(serde::Deserialize)]
struct AestheticsConfig {
    axes: Vec<String>,
    normalize: std::collections::BTreeMap<String, AxisNormalize>,
}

#[derive(serde::Deserialize)]
struct AxisNormalize {
    mean: f32,
    std: f32,
}

impl PerceptionModels {
    pub fn load(files: &PerceptionFiles) -> Result<Self, String> {
        crate::onnx::init_runtime(&files.runtime)?;

        let normalize = read_normalize(&files.aesthetics_config)?;
        let tokenizer = Tokenizer::from_file(&files.clap_tokenizer)
            .map_err(|error| format!("cannot read the CLAP tokenizer: {error}"))?;

        Ok(Self {
            aesthetics: crate::onnx::session(&files.aesthetics, THREADS)?,
            normalize,
            clap_audio: crate::onnx::session(&files.clap_audio, THREADS)?,
            clap_text: crate::onnx::session(&files.clap_text, THREADS)?,
            tokenizer,
            mel: ClapMel::new(),
        })
    }

    pub fn score(
        &mut self,
        stereo: &[f32],
        describe: &[String],
    ) -> Result<PerceptualScores, String> {
        self.score_cancellable(stereo, describe, &AtomicBool::new(false))
    }

    pub fn score_cancellable(
        &mut self,
        stereo: &[f32],
        describe: &[String],
        cancel: &AtomicBool,
    ) -> Result<PerceptualScores, String> {
        let mono: Vec<f32> = stereo
            .chunks_exact(2)
            .map(|frame| 0.5 * (frame[0] + frame[1]))
            .collect();

        if (mono.len() as f64) < MIN_SECONDS * INPUT_SAMPLE_RATE as f64 {
            return Err(format!(
                "perceptual scores need at least {MIN_SECONDS} s of audio"
            ));
        }

        if describe.len() > MAX_DESCRIPTIONS {
            return Err(format!("at most {MAX_DESCRIPTIONS} descriptions per call"));
        }

        let aesthetics = self.aesthetics(&mono, cancel)?;
        let similarity = if describe.is_empty() {
            Vec::new()
        } else {
            self.similarity(&mono, describe, cancel)?
        };

        Ok(PerceptualScores {
            aesthetics,
            similarity,
        })
    }

    fn aesthetics(&mut self, mono: &[f32], cancel: &AtomicBool) -> Result<Aesthetics, String> {
        let resampled =
            nodaw_dsp::sampler::wav::resample(mono, 1, INPUT_SAMPLE_RATE, AESTHETICS_RATE)?;
        let mut sums = [0.0f64; 4];
        let mut weight = 0.0f64;

        for (index, window) in resampled.chunks(AESTHETICS_WINDOW).enumerate() {
            if index > 0 && window.len() < AESTHETICS_RATE as usize {
                continue;
            }

            checkpoint(cancel)?;

            let input = Tensor::from_array(([1usize, window.len()], window.to_vec()))
                .map_err(onnx_error)?;
            let outputs = self
                .aesthetics
                .run(ort::inputs!["wav" => input])
                .map_err(onnx_error)?;
            let (_, raw) = outputs[0].try_extract_tensor::<f32>().map_err(onnx_error)?;
            let share = window.len() as f64 / AESTHETICS_WINDOW as f64;

            for (axis, sum) in sums.iter_mut().enumerate() {
                let (mean, std) = self.normalize[axis];

                *sum += f64::from(raw[axis] * std + mean) * share;
            }

            weight += share;
        }

        let axis = |index: usize| (sums[index] / weight) as f32;

        Ok(Aesthetics {
            enjoyment: axis(0),
            usefulness: axis(1),
            complexity: axis(2),
            quality: axis(3),
        })
    }

    fn similarity(
        &mut self,
        mono: &[f32],
        describe: &[String],
        cancel: &AtomicBool,
    ) -> Result<Vec<Similarity>, String> {
        let audio = self.audio_embedding(mono, cancel)?;
        let mut similarity = Vec::with_capacity(describe.len());

        for text in describe {
            checkpoint(cancel)?;

            let embedding = self.text_embedding(text)?;
            let score: f32 = audio
                .iter()
                .zip(embedding.iter())
                .map(|(left, right)| left * right)
                .sum();

            similarity.push(Similarity {
                text: text.clone(),
                score,
            });
        }

        Ok(similarity)
    }

    fn audio_embedding(&mut self, mono: &[f32], cancel: &AtomicBool) -> Result<Vec<f32>, String> {
        let mut sum = vec![0.0f32; 0];

        for (index, window) in mono.chunks(mel::WINDOW_SAMPLES).enumerate() {
            if index > 0 && window.len() < mel::WINDOW_SAMPLES / 5 {
                continue;
            }

            checkpoint(cancel)?;

            let features = self.mel.window(window);
            let input = Tensor::from_array(([1usize, 1, mel::FRAMES, mel::MEL_BANDS], features))
                .map_err(onnx_error)?;
            let outputs = self
                .clap_audio
                .run(ort::inputs!["mel" => input])
                .map_err(onnx_error)?;
            let (_, embedding) = outputs[0].try_extract_tensor::<f32>().map_err(onnx_error)?;
            let share = window.len() as f32 / mel::WINDOW_SAMPLES as f32;

            if sum.is_empty() {
                sum = vec![0.0; embedding.len()];
            }

            for (total, value) in sum.iter_mut().zip(embedding.iter()) {
                *total += value * share;
            }
        }

        Ok(normalized(sum))
    }

    fn text_embedding(&mut self, text: &str) -> Result<Vec<f32>, String> {
        let encoding = self
            .tokenizer
            .encode(text, true)
            .map_err(|error| format!("cannot tokenize `{text}`: {error}"))?;
        let ids: Vec<i64> = encoding.get_ids().iter().map(|&id| i64::from(id)).collect();
        let mask: Vec<i64> = encoding
            .get_attention_mask()
            .iter()
            .map(|&value| i64::from(value))
            .collect();
        let length = ids.len();
        let ids = Tensor::from_array(([1usize, length], ids)).map_err(onnx_error)?;
        let mask = Tensor::from_array(([1usize, length], mask)).map_err(onnx_error)?;
        let outputs = self
            .clap_text
            .run(ort::inputs!["ids" => ids, "att" => mask])
            .map_err(onnx_error)?;
        let (_, embedding) = outputs[0].try_extract_tensor::<f32>().map_err(onnx_error)?;

        Ok(normalized(embedding.to_vec()))
    }
}

pub const CANCELLED: &str = "perceptual scoring canceled";

fn checkpoint(cancel: &AtomicBool) -> Result<(), String> {
    if cancel.load(Ordering::Relaxed) {
        return Err(CANCELLED.into());
    }

    Ok(())
}

fn normalized(mut vector: Vec<f32>) -> Vec<f32> {
    let norm = vector.iter().map(|value| value * value).sum::<f32>().sqrt();

    if norm > 0.0 {
        vector.iter_mut().for_each(|value| *value /= norm);
    }

    vector
}

fn read_normalize(path: &Path) -> Result<[(f32, f32); 4], String> {
    let text = std::fs::read_to_string(path)
        .map_err(|error| format!("cannot read {}: {error}", path.display()))?;
    let config: AestheticsConfig = serde_json::from_str(&text)
        .map_err(|error| format!("invalid aesthetics config: {error}"))?;

    if config.axes != AXES {
        return Err(format!("aesthetics axes must be {AXES:?}"));
    }

    let mut normalize = [(0.0, 1.0); 4];

    for (index, axis) in AXES.iter().enumerate() {
        let entry = config
            .normalize
            .get(*axis)
            .ok_or_else(|| format!("aesthetics config lacks axis {axis}"))?;

        normalize[index] = (entry.mean, entry.std);
    }

    Ok(normalize)
}

fn onnx_error(error: impl std::fmt::Display) -> String {
    format!("perception model failed: {error}")
}

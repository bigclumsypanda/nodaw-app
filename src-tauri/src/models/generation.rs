use std::io::Cursor;

use base64::{engine::general_purpose::STANDARD, Engine as _};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use nodaw_models::pack::KIND_SFX_GENERATOR;
use nodaw_models::sfx::{GenerateError, GeneratedClip, SfxGenerator, MAX_SECONDS, MIN_SECONDS};
use serde::{Deserialize, Serialize};

use super::{installed_model, Loaded, ModelIdentity, ModelServices};

const MAX_CLIPS: usize = 8;
const ONSET_THRESHOLD: f32 = 0.003_162;
const ONSET_LEAD_SECONDS: f64 = 0.002;
const MAX_PROMPT_CHARS: usize = 400;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SfxGenerationRequest {
    pub prompt: String,
    pub seconds: f64,
    pub seeds: Vec<u64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GeneratedClipWav {
    pub seed: u64,
    pub wav_base64: String,
    pub frames: u64,
    pub sample_rate: u32,
    pub onset_seconds: f64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GeneratedSfx {
    pub clips: Vec<GeneratedClipWav>,
    pub model: ModelIdentity,
    pub runtime_version: String,
}

#[derive(Default)]
pub(super) struct GenerationSlot {
    running: Mutex<Option<Arc<AtomicBool>>>,
}

impl ModelServices {
    pub fn generate_sfx(
        &self,
        content_root: &Path,
        request: &SfxGenerationRequest,
        progress: &mut dyn FnMut(u64, u64),
    ) -> Result<GeneratedSfx, String> {
        validate(request)?;

        let cancel = self.generation.start()?;
        let result = self.run(content_root, request, &cancel, progress);

        self.generation.finish();

        result
    }

    pub fn cancel_sfx(&self) -> bool {
        self.generation.cancel()
    }

    fn run(
        &self,
        content_root: &Path,
        request: &SfxGenerationRequest,
        cancel: &AtomicBool,
        progress: &mut dyn FnMut(u64, u64),
    ) -> Result<GeneratedSfx, String> {
        let installed = installed_model(content_root, KIND_SFX_GENERATOR)?;
        let mut slot = self
            .generator
            .lock()
            .map_err(|_| "generator lock is poisoned".to_owned())?;

        if slot.as_ref().map(|loaded| &loaded.hash) != Some(&installed.hash) {
            *slot = None;

            let files = installed.entry.sfx_generator_files(&installed.directory)?;
            let threads = std::thread::available_parallelism()
                .map(|count| count.get())
                .unwrap_or(4)
                .clamp(1, 8);

            *slot = Some(Loaded {
                hash: installed.hash.clone(),
                identity: installed.identity.clone(),
                model: SfxGenerator::load(&files, threads)?,
            });
        }

        let loaded = slot.as_mut().expect("loaded above");
        let total = request.seeds.len() as u64 * 1000;
        let mut clips = Vec::with_capacity(request.seeds.len());

        for (index, seed) in request.seeds.iter().enumerate() {
            let base = index as u64 * 1000;
            let mut report = |fraction: f32| progress(base + (fraction * 1000.0) as u64, total);
            let clip = loaded
                .model
                .generate(
                    request.prompt.trim(),
                    request.seconds,
                    *seed,
                    cancel,
                    &mut report,
                )
                .map_err(|error| match error {
                    GenerateError::Cancelled => "generation canceled".to_owned(),
                    GenerateError::Failed(message) => message,
                })?;

            progress(base + 1000, total);
            clips.push(encode(&clip, *seed)?);
        }

        Ok(GeneratedSfx {
            clips,
            model: loaded.identity.clone(),
            runtime_version: loaded.model.runtime_version().to_owned(),
        })
    }
}

impl GenerationSlot {
    fn start(&self) -> Result<Arc<AtomicBool>, String> {
        let mut running = self
            .running
            .lock()
            .map_err(|_| "generation lock is poisoned".to_owned())?;

        if running.is_some() {
            return Err("another sound is being generated".into());
        }

        let flag = Arc::new(AtomicBool::new(false));

        *running = Some(flag.clone());

        Ok(flag)
    }

    fn finish(&self) {
        if let Ok(mut running) = self.running.lock() {
            *running = None;
        }
    }

    fn cancel(&self) -> bool {
        let Ok(running) = self.running.lock() else {
            return false;
        };

        running
            .as_ref()
            .map(|flag| flag.store(true, Ordering::Relaxed))
            .is_some()
    }
}

fn validate(request: &SfxGenerationRequest) -> Result<(), String> {
    let prompt = request.prompt.trim();

    if prompt.is_empty() || prompt.chars().count() > MAX_PROMPT_CHARS {
        return Err(format!(
            "the prompt must be 1..{MAX_PROMPT_CHARS} characters"
        ));
    }

    if !request.seconds.is_finite() || !(MIN_SECONDS..=MAX_SECONDS).contains(&request.seconds) {
        return Err(format!("seconds must be {MIN_SECONDS}..{MAX_SECONDS}"));
    }

    if request.seeds.is_empty() || request.seeds.len() > MAX_CLIPS {
        return Err(format!("generate 1..{MAX_CLIPS} clips per request"));
    }

    Ok(())
}

fn encode(clip: &GeneratedClip, seed: u64) -> Result<GeneratedClipWav, String> {
    let spec = hound::WavSpec {
        channels: clip.channels as u16,
        sample_rate: clip.sample_rate,
        bits_per_sample: 24,
        sample_format: hound::SampleFormat::Int,
    };
    let mut cursor = Cursor::new(Vec::new());
    let mut writer = hound::WavWriter::new(&mut cursor, spec).map_err(|error| error.to_string())?;

    for sample in &clip.interleaved {
        let value = (sample.clamp(-1.0, 1.0) * 8_388_607.0).round() as i32;

        writer
            .write_sample(value)
            .map_err(|error| error.to_string())?;
    }

    writer.finalize().map_err(|error| error.to_string())?;

    Ok(GeneratedClipWav {
        seed,
        wav_base64: STANDARD.encode(cursor.into_inner()),
        frames: (clip.interleaved.len() / clip.channels.max(1)) as u64,
        sample_rate: clip.sample_rate,
        onset_seconds: onset_seconds(clip),
    })
}

fn onset_seconds(clip: &GeneratedClip) -> f64 {
    let channels = clip.channels.max(1);
    let first = clip
        .interleaved
        .iter()
        .position(|sample| sample.abs() > ONSET_THRESHOLD)
        .map(|index| index / channels)
        .unwrap_or(0);
    let seconds = first as f64 / f64::from(clip.sample_rate.max(1)) - ONSET_LEAD_SECONDS;

    (seconds.max(0.0) * 1000.0).round() / 1000.0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_onset_skips_leading_silence_but_keeps_the_attack() {
        let mut interleaved = vec![0.0f32; 2 * 4_410];

        interleaved.extend([0.5, 0.5, 0.2, 0.2]);

        let clip = GeneratedClip {
            interleaved,
            channels: 2,
            sample_rate: 44_100,
            seed: 1,
        };

        assert_eq!(onset_seconds(&clip), 0.098);
        assert_eq!(
            onset_seconds(&GeneratedClip {
                interleaved: vec![0.0; 8],
                channels: 2,
                sample_rate: 44_100,
                seed: 1
            }),
            0.0
        );
    }
}

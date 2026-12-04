use std::path::{Path, PathBuf};
use std::sync::Mutex;

use nodaw_dsp::analysis::tonal::{self, TonalProfile};
use nodaw_models::audio;
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::security::error::CommandError;
use crate::security::path_guard::PathGuard;

const EXTENSIONS: [&str; 4] = ["wav", "flac", "ogg", "mp3"];
const MAX_FILE_BYTES: u64 = 64 * 1024 * 1024;
const MAX_SECONDS: usize = 20 * 60;
const TARGET_RATE: u32 = 48_000;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReferenceAnalysis {
    pub name: String,
    pub extension: String,
    pub sha256: String,
    pub base64: String,
    pub profile: TonalProfile,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MeasureReferenceRequest {
    pub base64: String,
}

fn lock_error(_: std::sync::PoisonError<std::sync::MutexGuard<'_, PathGuard>>) -> CommandError {
    CommandError::service("path guard lock is poisoned")
}

#[tauri::command(rename = "analysis.pick_reference")]
pub async fn analysis_pick_reference(
    guard: State<'_, Mutex<PathGuard>>,
) -> Result<Option<ReferenceAnalysis>, CommandError> {
    let picked = rfd::AsyncFileDialog::new()
        .set_title("Pick a reference recording")
        .add_filter("Audio", &EXTENSIONS)
        .pick_file()
        .await;

    let Some(file) = picked else {
        return Ok(None);
    };

    let path: PathBuf = {
        let mut guard = guard.lock().map_err(lock_error)?;

        guard.register_user_selected_file(file.path().to_path_buf())?
    };

    tauri::async_runtime::spawn_blocking(move || analyze(&path))
        .await
        .map_err(|error| CommandError::service(format!("reference analysis failed: {error}")))?
        .map(Some)
        .map_err(CommandError::service)
}

#[tauri::command(rename = "analysis.measure_reference")]
pub async fn analysis_measure_reference(
    request: MeasureReferenceRequest,
) -> Result<TonalProfile, CommandError> {
    use base64::Engine as _;

    tauri::async_runtime::spawn_blocking(move || {
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(request.base64)
            .map_err(|error| error.to_string())?;

        if bytes.len() as u64 > MAX_FILE_BYTES {
            return Err(format!(
                "the reference is larger than {} MiB",
                MAX_FILE_BYTES / 1024 / 1024
            ));
        }

        profile(&bytes)
    })
    .await
    .map_err(|error| CommandError::service(format!("reference analysis failed: {error}")))?
    .map_err(CommandError::service)
}

fn analyze(path: &Path) -> Result<ReferenceAnalysis, String> {
    use base64::Engine as _;
    use sha2::Digest as _;

    let size = std::fs::metadata(path)
        .map_err(|error| error.to_string())?
        .len();

    if size > MAX_FILE_BYTES {
        return Err(format!(
            "the reference is larger than {} MiB",
            MAX_FILE_BYTES / 1024 / 1024
        ));
    }

    let bytes = std::fs::read(path).map_err(|error| error.to_string())?;
    let profile = profile(&bytes)?;
    let name = path
        .file_stem()
        .map(|stem| stem.to_string_lossy().into_owned())
        .unwrap_or_default();
    let sha256 = sha2::Sha256::digest(&bytes)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();

    Ok(ReferenceAnalysis {
        name,
        extension: extension(&bytes).to_owned(),
        sha256,
        base64: base64::engine::general_purpose::STANDARD.encode(&bytes),
        profile,
    })
}

fn profile(bytes: &[u8]) -> Result<TonalProfile, String> {
    let decoded = audio::decode(bytes, MAX_SECONDS).map_err(|error| {
        error
            .replace("the file", "the reference")
            .replace("the audio", "the reference")
    })?;
    let samples = audio::resample_stereo(&decoded, TARGET_RATE)?;

    tonal::profile(&samples, TARGET_RATE as f32).ok_or_else(|| "the reference is silent".to_owned())
}

fn extension(bytes: &[u8]) -> &'static str {
    audio::format_of(bytes).unwrap_or("mp3")
}

#[cfg(test)]
mod tests {
    use std::io::Cursor;

    use super::*;

    fn wav(seconds: f32) -> Vec<u8> {
        let spec = hound::WavSpec {
            channels: 2,
            sample_rate: 44_100,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        };
        let mut bytes = Cursor::new(Vec::new());
        let mut writer = hound::WavWriter::new(&mut bytes, spec).expect("writer");

        for index in 0..(44_100.0 * seconds) as usize {
            let value = (0.3
                * (2.0 * std::f32::consts::PI * 1_000.0 * index as f32 / 44_100.0).sin()
                * 32_767.0) as i16;

            writer.write_sample(value).expect("left");
            writer.write_sample(value).expect("right");
        }

        writer.finalize().expect("finalize");
        bytes.into_inner()
    }

    #[test]
    fn a_resampled_wav_profiles_its_tone_in_the_right_band() {
        let decoded = audio::decode(&wav(3.0), MAX_SECONDS).expect("decode");
        let samples = audio::resample_stereo(&decoded, TARGET_RATE).expect("resample");
        let profile = profile(&wav(3.0)).expect("profile");
        let loudest = profile
            .bands_db
            .iter()
            .enumerate()
            .max_by(|left, right| left.1.total_cmp(right.1))
            .map(|(index, _)| index);

        assert_eq!(samples.len() / 2, 3 * 48_000);
        assert_eq!(loudest, Some(16), "the 1 kHz band");
    }

    #[test]
    fn unsupported_and_empty_audio_is_refused() {
        assert!(profile(b"not audio at all").is_err());
        assert!(profile(&wav(0.0)).is_err());
    }
}

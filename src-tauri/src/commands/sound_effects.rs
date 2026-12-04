use std::path::PathBuf;

use base64::Engine as _;
use serde::{Deserialize, Serialize};
use tauri::Manager as _;

use crate::security::error::CommandError;

const FOLDER: &str = "sound-effects";
const MAX_SAMPLE_BYTES: usize = 16 * 1024 * 1024;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct KeepSampleRequest {
    pub name: String,
    pub base64: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LoadSampleRequest {
    pub name: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PruneSamplesRequest {
    pub keep: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SampleBytes {
    pub base64: String,
}

fn folder(app: &tauri::AppHandle) -> Result<PathBuf, CommandError> {
    app.path()
        .app_data_dir()
        .map(|data| data.join(FOLDER))
        .map_err(|error| CommandError::service(format!("no app data folder: {error}")))
}

fn checked(name: &str) -> Result<&str, CommandError> {
    let stem = name
        .strip_prefix("gen-")
        .and_then(|rest| rest.strip_suffix(".wav"));
    let valid = name.len() <= 128
        && stem.is_some_and(|stem| {
            !stem.is_empty()
                && stem
                    .chars()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
        });

    if valid {
        Ok(name)
    } else {
        Err(CommandError::service("not a generated sample name"))
    }
}

#[tauri::command(rename = "sound_effects.keep_sample")]
pub fn sound_effects_keep_sample(
    app: tauri::AppHandle,
    request: KeepSampleRequest,
) -> Result<(), CommandError> {
    let name = checked(&request.name)?;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(request.base64.as_bytes())
        .map_err(|_| CommandError::service("the sample is not base64"))?;

    if bytes.len() > MAX_SAMPLE_BYTES {
        return Err(CommandError::service(
            "the sample is too large for an effect",
        ));
    }

    let folder = folder(&app)?;
    let file = folder.join(name);

    if file.is_file() {
        return Ok(());
    }

    std::fs::create_dir_all(&folder)
        .and_then(|_| crate::filesystem::atomic_write(&file, &bytes))
        .map_err(|error| CommandError::service(format!("cannot keep the sample: {error}")))
}

#[tauri::command(rename = "sound_effects.load_sample")]
pub fn sound_effects_load_sample(
    app: tauri::AppHandle,
    request: LoadSampleRequest,
) -> Result<SampleBytes, CommandError> {
    let name = checked(&request.name)?;
    let file = folder(&app)?.join(name);
    let size = std::fs::metadata(&file)
        .map_err(|_| CommandError::service("the library no longer has this effect's sample"))?
        .len();

    if size > MAX_SAMPLE_BYTES as u64 {
        return Err(CommandError::service("the library's sample is too large"));
    }

    let bytes = std::fs::read(&file)
        .map_err(|error| CommandError::service(format!("cannot read the sample: {error}")))?;

    Ok(SampleBytes {
        base64: base64::engine::general_purpose::STANDARD.encode(&bytes),
    })
}

#[tauri::command(rename = "sound_effects.prune_samples")]
pub fn sound_effects_prune_samples(
    app: tauri::AppHandle,
    request: PruneSamplesRequest,
) -> Result<(), CommandError> {
    let folder = folder(&app)?;
    let Ok(entries) = std::fs::read_dir(&folder) else {
        return Ok(());
    };

    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();

        if checked(&name).is_ok() && !request.keep.contains(&name) {
            let _ = std::fs::remove_file(entry.path());
        }
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::checked;

    #[test]
    fn only_generated_sample_names_reach_the_library_folder() {
        assert!(checked("gen-door-1-0a1b2c3d.wav").is_ok());
        assert!(checked("gen-.wav").is_err());
        assert!(checked("gen-../x.wav").is_err());
        assert!(checked("door.wav").is_err());
        assert!(checked("gen-Door.wav").is_err());
    }
}

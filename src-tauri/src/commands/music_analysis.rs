use std::sync::Arc;

use nodaw_models::music::analysis::TimeSpan;
use nodaw_models::music::{SongAnalysis, SOURCES};
use serde::{Deserialize, Serialize};
use tauri::{Emitter, State};

use crate::models::{AnalysisProgress, AnalysisStatus, MusicAnalysisQueue, Notify};
use crate::persistence::workspace_files::workspace_file_store;
use crate::security::error::CommandError;

pub const PROGRESS_EVENT: &str = "music-analysis://progress";
const MAX_POINTS: usize = 4096;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AnalysisRequest {
    sha256: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CleanVocalsRequest {
    sha256: String,
    spans: Option<Vec<SpanRequest>>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SpanRequest {
    start: f64,
    end: f64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StemRequest {
    sha256: String,
    stem: String,
    points: usize,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StemAudioRequest {
    sha256: String,
    stem: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StemAudio {
    data_base64: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StemPeaks {
    seconds: f64,
    peaks: Vec<f32>,
}

impl StemPeaks {
    pub fn new(seconds: f64, peaks: Vec<f32>) -> Self {
        Self { seconds, peaks }
    }
}

#[tauri::command(rename = "music_analysis.request")]
pub fn music_analysis_request(
    app: tauri::AppHandle,
    queue: State<'_, MusicAnalysisQueue>,
    request: AnalysisRequest,
) -> Result<AnalysisStatus, CommandError> {
    let root = crate::commands::content::app_content_root(&app);
    let notify = notifier(&app);

    queue
        .request(root, &request.sha256, notify)
        .map_err(CommandError::service)
}

#[tauri::command(rename = "music_analysis.request_clean_vocals")]
pub fn music_analysis_request_clean_vocals(
    app: tauri::AppHandle,
    queue: State<'_, MusicAnalysisQueue>,
    request: CleanVocalsRequest,
) -> Result<AnalysisStatus, CommandError> {
    let root = crate::commands::content::app_content_root(&app);
    let notify = notifier(&app);
    let spans = request.spans.map(|spans| {
        spans
            .into_iter()
            .filter(|span| span.start.is_finite() && span.end.is_finite())
            .map(|span| TimeSpan {
                start: span.start,
                end: span.end,
            })
            .collect()
    });

    queue
        .request_clean_vocals(root, &request.sha256, spans, notify)
        .map_err(CommandError::service)
}

#[tauri::command(rename = "music_analysis.clean_status")]
pub fn music_analysis_clean_status(
    queue: State<'_, MusicAnalysisQueue>,
    request: AnalysisRequest,
) -> AnalysisStatus {
    queue.clean_status(&request.sha256)
}

#[tauri::command(rename = "music_analysis.status")]
pub fn music_analysis_status(
    queue: State<'_, MusicAnalysisQueue>,
    request: AnalysisRequest,
) -> AnalysisStatus {
    queue.status(&request.sha256)
}

#[tauri::command(rename = "music_analysis.get", async)]
pub fn music_analysis_get(
    queue: State<'_, MusicAnalysisQueue>,
    request: AnalysisRequest,
) -> Option<SongAnalysis> {
    queue.get(&request.sha256)
}

#[tauri::command(rename = "music_analysis.cancel")]
pub fn music_analysis_cancel(
    app: tauri::AppHandle,
    queue: State<'_, MusicAnalysisQueue>,
    request: AnalysisRequest,
) -> AnalysisStatus {
    queue.cancel(&request.sha256, &notifier(&app))
}

fn notifier(app: &tauri::AppHandle) -> Notify {
    let emitter = app.clone();

    Arc::new(move |progress: AnalysisProgress| {
        let _ = emitter.emit(PROGRESS_EVENT, progress);
    })
}

#[tauri::command(rename = "music_analysis.stem", async)]
pub fn music_analysis_stem(
    queue: State<'_, MusicAnalysisQueue>,
    request: StemRequest,
) -> Result<StemPeaks, CommandError> {
    let points = request.points.clamp(1, MAX_POINTS);

    if request.stem == "vocals.clean" {
        return clean_peaks(&queue, &request.sha256, points);
    }

    if !SOURCES.contains(&request.stem.as_str()) {
        return Err(CommandError::service(format!(
            "`{}` is not a stem",
            request.stem
        )));
    }

    let dir = workspace_file_store()
        .derived(&request.sha256)
        .ok_or_else(|| CommandError::service("not a file hash"))?;
    let bytes = std::fs::read(dir.join(format!("{}.flac", request.stem)))
        .map_err(|_| CommandError::service("the take has no stems yet"))?;
    let decoded = nodaw_models::audio::decode(&bytes, 20 * 60).map_err(CommandError::service)?;

    Ok(StemPeaks {
        seconds: decoded.seconds(),
        peaks: peaks(&decoded.samples, points),
    })
}

#[tauri::command(rename = "music_analysis.stem_audio", async)]
pub fn music_analysis_stem_audio(
    queue: State<'_, MusicAnalysisQueue>,
    request: StemAudioRequest,
) -> Result<StemAudio, CommandError> {
    use base64::{engine::general_purpose::STANDARD as BASE64_STANDARD, Engine as _};

    if !SOURCES.contains(&request.stem.as_str()) {
        return Err(CommandError::service(format!(
            "`{}` is not a stem",
            request.stem
        )));
    }

    let dir = workspace_file_store()
        .derived(&request.sha256)
        .ok_or_else(|| CommandError::service("not a file hash"))?;
    let mut bytes = std::fs::read(dir.join(format!("{}.flac", request.stem)))
        .map_err(|_| CommandError::service("the take has no stems yet"))?;

    // Stems cached by older builds need the STREAMINFO fix to play on macOS.
    crate::commands::format_export::fixed_block_stream_info(&mut bytes);

    let regions = if request.stem == "vocals" {
        queue
            .get(&request.sha256)
            .map(|analysis| analysis.stems.vocals_clean)
            .unwrap_or_default()
    } else {
        Vec::new()
    };

    if regions.is_empty() {
        return Ok(StemAudio {
            data_base64: BASE64_STANDARD.encode(bytes),
        });
    }

    let mut vocal = nodaw_models::audio::decode(&bytes, 20 * 60).map_err(CommandError::service)?;

    for region in &regions {
        let Ok(clean) = std::fs::read(dir.join(crate::models::clean_vocal_file_name(region)))
        else {
            continue;
        };
        let decoded =
            nodaw_models::audio::decode(&clean, 20 * 60).map_err(CommandError::service)?;
        let samples = nodaw_models::audio::resample_stereo(&decoded, vocal.rate)
            .map_err(CommandError::service)?;
        let from = ((region.start * f64::from(vocal.rate)) as usize * 2).min(vocal.samples.len());
        let to = (from + samples.len()).min(vocal.samples.len());

        vocal.samples[from..to].copy_from_slice(&samples[..to - from]);
    }

    let flac = crate::commands::format_export::encode_flac(&vocal.samples, vocal.rate, None, None)
        .map_err(CommandError::service)?;

    Ok(StemAudio {
        data_base64: BASE64_STANDARD.encode(flac),
    })
}

fn clean_peaks(
    queue: &MusicAnalysisQueue,
    sha256: &str,
    points: usize,
) -> Result<StemPeaks, CommandError> {
    let analysis = queue
        .get(sha256)
        .ok_or_else(|| CommandError::service("the take is not analyzed"))?;
    let dir = workspace_file_store()
        .derived(sha256)
        .ok_or_else(|| CommandError::service("not a file hash"))?;
    let seconds = analysis.duration_seconds;
    let mut out = vec![0.0f32; points];

    for region in &analysis.stems.vocals_clean {
        let Ok(bytes) = std::fs::read(dir.join(crate::models::clean_vocal_file_name(region)))
        else {
            continue;
        };
        let decoded =
            nodaw_models::audio::decode(&bytes, 20 * 60).map_err(CommandError::service)?;
        let from = ((region.start / seconds * points as f64) as usize).min(points);
        let to = ((region.end / seconds * points as f64).ceil() as usize).clamp(from, points);

        for (slot, peak) in out[from..to]
            .iter_mut()
            .zip(peaks(&decoded.samples, to - from))
        {
            *slot = slot.max(peak);
        }
    }

    Ok(StemPeaks {
        seconds,
        peaks: out,
    })
}

pub fn peaks(stereo: &[f32], points: usize) -> Vec<f32> {
    let frames = stereo.len() / 2;

    (0..points)
        .map(|point| {
            let from = frame_at(point, points, frames);
            let to = frame_at(point + 1, points, frames)
                .max(from + 1)
                .min(frames);

            stereo
                .get(2 * from..2 * to)
                .unwrap_or_default()
                .iter()
                .fold(0.0f32, |peak, sample| peak.max(sample.abs()))
                .min(1.0)
        })
        .collect()
}

fn frame_at(point: usize, points: usize, frames: usize) -> usize {
    (point as u64 * frames as u64 / points.max(1) as u64) as usize
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn peaks_take_the_loudest_sample_of_each_slice() {
        let stereo = [0.1, -0.5, 0.2, 0.2, 0.9, 0.0, 0.0, -0.3];

        assert_eq!(peaks(&stereo, 2), vec![0.5, 0.9]);
        assert_eq!(peaks(&stereo, 1), vec![0.9]);
    }
}

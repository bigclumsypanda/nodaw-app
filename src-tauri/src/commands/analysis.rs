use base64::{engine::general_purpose::STANDARD, Engine as _};
use nodaw_dsp::analysis::{listen_report, spectrum, METHOD_VERSION};
use nodaw_dsp::factories::DefaultInstrumentFactory;
use nodaw_dsp::plan::RenderPlan;
use nodaw_dsp::traits::EngineFactories;
use serde::{Deserialize, Serialize};

use std::sync::atomic::{AtomicBool, Ordering};

use tauri::State;

use crate::commands::listen_cancel::ListenCancels;
use crate::security::error::CommandError;

const MAX_RANGE_FRAMES: u64 = 48_000 * 30;
const MAX_PRE_ROLL_FRAMES: u64 = 48_000 * 5;
const DEFAULT_SPECTROGRAM_WIDTH: u32 = 1_024;
const DEFAULT_SPECTROGRAM_HEIGHT: u32 = 256;
const MAX_SPECTROGRAM_DIMENSION: u32 = 2_048;
const WAVEFORM_COLUMNS: usize = 512;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ListenRequest {
    pub plan: RenderPlan,
    pub from_frame: u64,
    pub to_frame: u64,
    #[serde(default)]
    pub pre_roll_frames: Option<u64>,
    #[serde(default)]
    pub period_frames: Option<u64>,
    #[serde(default)]
    pub spectrogram_width: Option<u32>,
    #[serde(default)]
    pub spectrogram_height: Option<u32>,
    #[serde(default)]
    pub describe: Option<Vec<String>>,
    #[serde(default)]
    pub cancel_id: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ListenResult {
    pub method: String,
    pub frames: u64,
    pub spectrogram_png_base64: String,
    pub spectrogram_width: u32,
    pub spectrogram_height: u32,
    pub waveform: Vec<f32>,
    pub metrics: serde_json::Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub perception: Option<serde_json::Value>,
}

pub fn listen_with_factories(
    request: &ListenRequest,
    factories: EngineFactories,
    cancel: &AtomicBool,
    perceive: impl FnOnce(&[f32], &[String]) -> serde_json::Value,
) -> Result<ListenResult, String> {
    if request.to_frame <= request.from_frame {
        return Err("analysis range must end after it starts".into());
    }

    if request.to_frame - request.from_frame > MAX_RANGE_FRAMES {
        return Err(format!(
            "analysis range is longer than {MAX_RANGE_FRAMES} frames (30 s)"
        ));
    }

    let pre_roll = request
        .pre_roll_frames
        .unwrap_or(0)
        .min(MAX_PRE_ROLL_FRAMES);
    checkpoint(cancel)?;

    let scope = nodaw_dsp::offline::cancel_scope(cancel);
    let samples = nodaw_dsp::analysis::render_range_with_factories(
        &request.plan,
        request.from_frame,
        request.to_frame,
        pre_roll,
        factories,
    )?;

    drop(scope);
    checkpoint(cancel)?;

    let frames = (request.to_frame - request.from_frame) as usize;
    let perception = request
        .describe
        .as_deref()
        .map(|describe| perceive(&samples, describe));

    checkpoint(cancel)?;
    let analysis = spectrum::analyze(&samples, 48_000.0);
    let spectrogram = &analysis.spectrogram;
    let width = request
        .spectrogram_width
        .unwrap_or(DEFAULT_SPECTROGRAM_WIDTH)
        .clamp(16, MAX_SPECTROGRAM_DIMENSION);
    let height = request
        .spectrogram_height
        .unwrap_or(DEFAULT_SPECTROGRAM_HEIGHT)
        .clamp(8, MAX_SPECTROGRAM_DIMENSION);
    let png = spectrogram_png(spectrogram, width, height)?;
    let waveform = spectrum::waveform_envelope(&samples, WAVEFORM_COLUMNS);
    let mut waveform_flat = Vec::with_capacity(waveform.len() * 2);

    for (min, max) in waveform {
        waveform_flat.push(min);
        waveform_flat.push(max);
    }

    let metrics = listen_report::metrics(
        &samples,
        &analysis,
        &listen_report::ListenRange {
            from_frame: request.from_frame,
            to_frame: request.to_frame,
            pre_roll_frames: pre_roll,
            period_frames: request.period_frames,
        },
    );

    Ok(ListenResult {
        method: METHOD_VERSION.into(),
        frames: frames as u64,
        spectrogram_png_base64: STANDARD.encode(png),
        spectrogram_width: width,
        spectrogram_height: height,
        waveform: waveform_flat,
        metrics,
        perception,
    })
}

fn spectrogram_png(
    spectrogram: &spectrum::Spectrogram,
    width: u32,
    height: u32,
) -> Result<Vec<u8>, String> {
    let mut pixels = Vec::with_capacity((width * height * 3) as usize);

    for y in 0..height {
        let band = (height - 1 - y) as usize * spectrogram.bands / height.max(1) as usize;

        for x in 0..width {
            let frame = x as usize * spectrogram.frames / width.max(1) as usize;
            let db = spectrogram
                .data_db
                .get(frame.min(spectrogram.frames.saturating_sub(1)) * spectrogram.bands + band)
                .copied()
                .unwrap_or(spectrum::DB_FLOOR);
            let normalized = ((db - spectrum::DB_FLOOR) / -spectrum::DB_FLOOR).clamp(0.0, 1.0);
            let (red, green, blue) = heat(normalized);

            pixels.push(red);
            pixels.push(green);
            pixels.push(blue);
        }
    }

    let mut buffer = Vec::new();
    let mut encoder = png::Encoder::new(&mut buffer, width, height);

    encoder.set_color(png::ColorType::Rgb);
    encoder.set_depth(png::BitDepth::Eight);
    encoder
        .write_header()
        .map_err(|error| format!("png header: {error}"))?
        .write_image_data(&pixels)
        .map_err(|error| format!("png data: {error}"))?;

    Ok(buffer)
}

fn heat(value: f32) -> (u8, u8, u8) {
    const STOPS: [(f32, f32, f32); 5] = [
        (0.0, 0.0, 0.0),
        (48.0, 12.0, 92.0),
        (168.0, 38.0, 120.0),
        (250.0, 140.0, 40.0),
        (255.0, 250.0, 200.0),
    ];
    let scaled = value.clamp(0.0, 1.0) * (STOPS.len() - 1) as f32;
    let index = (scaled.floor() as usize).min(STOPS.len() - 2);
    let fraction = scaled - index as f32;
    let mix = |from: f32, to: f32| (from + (to - from) * fraction).clamp(0.0, 255.0) as u8;

    (
        mix(STOPS[index].0, STOPS[index + 1].0),
        mix(STOPS[index].1, STOPS[index + 1].1),
        mix(STOPS[index].2, STOPS[index + 1].2),
    )
}

const LISTEN_CANCELLED: &str = "listen canceled";

fn checkpoint(cancel: &AtomicBool) -> Result<(), String> {
    if cancel.load(Ordering::Relaxed) {
        return Err(LISTEN_CANCELLED.into());
    }

    Ok(())
}

#[tauri::command(rename = "analysis.listen")]
pub async fn analysis_listen(
    app: tauri::AppHandle,
    cancels: State<'_, ListenCancels>,
    request: ListenRequest,
) -> Result<ListenResult, CommandError> {
    let content_root = crate::commands::content::app_content_root(&app);
    let defaults = EngineFactories::default();
    let factories = crate::plugin_host::wrap(
        EngineFactories {
            instruments: std::sync::Arc::new(DefaultInstrumentFactory::exporting(content_root)),
            effects: defaults.effects,
        },
        &crate::plugin_host::plugins(),
        crate::plugin_host::Mode::Offline,
    );

    let worker = app.clone();
    let cancel_id = request.cancel_id.clone();
    let cancel = cancel_id
        .as_deref()
        .map(|id| cancels.start(id))
        .unwrap_or_default();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let heard = crate::background::run(crate::background::Priority::User, || {
            crate::plugin_host::retrying(|| {
                listen_with_factories(&request, factories.clone(), &cancel, |samples, describe| {
                    perceive(&worker, samples, describe, &cancel)
                })
            })
        });

        crate::memory::release_soon();

        heard
    })
    .await;

    if let Some(id) = cancel_id {
        cancels.finish(&id);
    }

    result
        .map_err(|error| CommandError::service(format!("analysis worker failed: {error}")))?
        .map_err(CommandError::service)
}

fn perceive(
    app: &tauri::AppHandle,
    samples: &[f32],
    describe: &[String],
    cancel: &AtomicBool,
) -> serde_json::Value {
    use tauri::Manager;

    let Some(root) = crate::commands::content::app_content_root(app) else {
        return serde_json::json!({ "status": "unavailable", "reason": "the content directory is unavailable" });
    };
    let services = app.state::<crate::models::ModelServices>();

    match services.perceptual_scores(&root, samples, describe, cancel) {
        Ok((scores, model)) => serde_json::json!({
            "status": "ok",
            "aesthetics": scores.aesthetics,
            "similarity": scores.similarity,
            "model": model,
        }),
        Err(reason) => serde_json::json!({ "status": "unavailable", "reason": reason }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn listen(request: &ListenRequest) -> Result<ListenResult, String> {
        listen_with_factories(
            request,
            EngineFactories::default(),
            &AtomicBool::new(false),
            |_, _| serde_json::Value::Null,
        )
    }

    fn request(from: u64, to: u64) -> ListenRequest {
        ListenRequest {
            plan: nodaw_dsp::testing::fixture_plan(),
            from_frame: from,
            to_frame: to,
            pre_roll_frames: None,
            period_frames: None,
            spectrogram_width: Some(64),
            spectrogram_height: Some(32),
            describe: None,
            cancel_id: None,
        }
    }

    #[test]
    fn renders_a_range_into_a_png_and_metrics() {
        let result = listen(&request(0, 24_000)).expect("listen");

        assert_eq!(result.method, "analysis-v1");
        assert_eq!(result.frames, 24_000);
        assert_eq!(result.waveform.len(), WAVEFORM_COLUMNS * 2);
        let png = STANDARD.decode(&result.spectrogram_png_base64).unwrap();

        assert!(png.starts_with(b"\x89PNG\r\n\x1a\n"));
        assert!(result.metrics["loudness"]["integratedLufs"].is_number());
        assert!(result.metrics["bands"]["midDb"].is_number());
    }

    #[test]
    fn rejects_oversized_and_inverted_ranges() {
        assert!(listen(&request(10, 10)).is_err());
        assert!(listen(&request(0, MAX_RANGE_FRAMES + 1)).is_err());

        let mut with_seam = request(0, 48_000);

        with_seam.period_frames = Some(24_000);

        let result = listen(&with_seam).expect("seam");

        assert!(result.metrics["seam"]["periodRms"].is_number());
    }
}

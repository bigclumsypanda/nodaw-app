use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::sync::Mutex;

use nodaw_dsp::analysis::loudness;
use nodaw_dsp::dsp::gain_from_db;
use nodaw_dsp::export::encode_wav_16;
use nodaw_dsp::export::wav::quantized_samples;
use nodaw_dsp::factories::DefaultInstrumentFactory;
use nodaw_dsp::offline::{OfflineRenderOptions, OfflineRenderer};
use nodaw_dsp::plan::RenderPlan;
use nodaw_dsp::safety::SAFETY_CEILING_DB;
use nodaw_dsp::traits::EngineFactories;
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::commands::mp3_encode::Mp3Encoder;
use crate::filesystem::atomic_write;
use crate::security::error::CommandError;
use crate::security::path_guard::PathGuard;

pub const MAX_SFX_PLANS: usize = 16;
pub const MAX_SFX_DURATION_FRAMES: u64 = 48_000 * 30;
const ACTIVE_FLOOR_DBFS: f32 = -60.0;
const MAX_GAIN_CORRECTION_DB: f32 = 24.0;
const MAX_SFX_TAIL_SECONDS: f32 = 2.0;
pub const DEFAULT_TARGET_RMS_DBFS: f32 = -18.0;
pub(crate) const MIN_TARGET_RMS_DBFS: f32 = -48.0;
pub(crate) const MAX_TARGET_RMS_DBFS: f32 = 0.0;
const DEFAULT_BASE_NAME: &str = "sfx";
const MAX_BASE_NAME_CHARS: usize = 96;
const MAX_CREDITS_CHARS: usize = 8_192;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExportSfxVariantsRequest {
    pub plans: Vec<RenderPlan>,
    pub base_name: String,
    #[serde(default)]
    pub target_rms_dbfs: Option<f32>,
    #[serde(default)]
    pub credits: Option<String>,
    #[serde(default)]
    pub folder: Option<String>,
    #[serde(default)]
    pub overwrite: bool,
    #[serde(default)]
    pub format: SfxFileFormat,
}

#[derive(Debug, Clone, Copy, Default, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum SfxFileFormat {
    #[default]
    Wav,
    Mp3,
}

impl SfxFileFormat {
    fn extension(self) -> &'static str {
        match self {
            Self::Wav => "wav",
            Self::Mp3 => "mp3",
        }
    }

    fn bytes(self, rendered: SfxVariantWav) -> Result<Vec<u8>, String> {
        match self {
            Self::Wav => Ok(rendered.wav),
            Self::Mp3 => {
                let mut encoder = Mp3Encoder::new()?;

                for chunk in rendered.samples.chunks(8_192 * 2) {
                    encoder.write(chunk)?;
                }

                encoder.finish()
            }
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportSfxVariantFile {
    pub path: String,
    pub rms_dbfs: Option<f32>,
    pub peak_dbfs: Option<f32>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportSfxVariantsResult {
    pub directory: String,
    pub files: Vec<ExportSfxVariantFile>,
}

#[derive(Debug)]
pub struct SfxVariantWav {
    pub wav: Vec<u8>,
    pub samples: Vec<f32>,
    pub rms_dbfs: Option<f32>,
    pub peak_dbfs: Option<f32>,
}

fn lock_error(_: std::sync::PoisonError<std::sync::MutexGuard<'_, PathGuard>>) -> CommandError {
    CommandError::service("path guard lock is poisoned")
}

fn variant_file_name(base: &str, index: usize, format: SfxFileFormat) -> String {
    format!("{base}_{:02}.{}", index + 1, format.extension())
}

fn safe_base_name(value: &str) -> String {
    let candidate = Path::new(value.trim())
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or(DEFAULT_BASE_NAME)
        .trim();
    let stem = candidate
        .strip_suffix(".wav")
        .or_else(|| candidate.strip_suffix(".WAV"))
        .unwrap_or(candidate)
        .trim()
        .trim_matches('.');
    let stem = stem.trim();

    if stem.is_empty() {
        DEFAULT_BASE_NAME.to_owned()
    } else {
        stem.chars().take(MAX_BASE_NAME_CHARS).collect()
    }
}

pub(crate) fn active_window_metrics(samples: &[f32]) -> (Option<f32>, Option<f32>) {
    let threshold = 10f32.powf(ACTIVE_FLOOR_DBFS / 20.0);
    let frames = samples.len() / 2;
    let mut first: Option<usize> = None;
    let mut last = 0usize;

    for frame in 0..frames {
        let magnitude = samples[frame * 2].abs().max(samples[frame * 2 + 1].abs());

        if magnitude >= threshold {
            first.get_or_insert(frame);
            last = frame;
        }
    }

    let Some(first) = first else {
        return (None, None);
    };

    let mut sum = 0.0f64;
    let mut peak = 0.0f32;
    let mut count = 0u64;

    for frame in first..=last {
        for sample in &samples[frame * 2..frame * 2 + 2] {
            sum += f64::from(*sample) * f64::from(*sample);
            peak = peak.max(sample.abs());
            count += 1;
        }
    }

    let rms = if count == 0 {
        0.0
    } else {
        (sum / count as f64).sqrt() as f32
    };

    (loudness::linear_to_db(rms), loudness::linear_to_db(peak))
}

pub(crate) fn render_sfx_samples(
    plan: &RenderPlan,
    content_root: Option<PathBuf>,
) -> Result<Vec<f32>, String> {
    if plan.duration_frames > MAX_SFX_DURATION_FRAMES {
        return Err(format!(
            "sfx plan is longer than {} s",
            MAX_SFX_DURATION_FRAMES / 48_000
        ));
    }

    let options = OfflineRenderOptions {
        block_frames: 512,
        max_tail_seconds: MAX_SFX_TAIL_SECONDS,
    };
    let factories = crate::plugin_host::wrap(
        EngineFactories {
            instruments: std::sync::Arc::new(DefaultInstrumentFactory::exporting(content_root)),
            effects: EngineFactories::default().effects,
        },
        &crate::plugin_host::plugins(),
        crate::plugin_host::Mode::Offline,
    );
    let cancel = AtomicBool::new(false);

    crate::plugin_host::retrying(|| {
        OfflineRenderer::with_factories(plan, options, factories.clone())
            .map_err(|error| error.to_string())?
            .render(&cancel, &mut |_, _| {})
            .map_err(|error| error.to_string())
    })
}

pub fn render_sfx_variant_wav(
    plan: &RenderPlan,
    target_rms_dbfs: f32,
    content_root: Option<PathBuf>,
) -> Result<SfxVariantWav, String> {
    let mut samples = render_sfx_samples(plan, content_root)?;
    let (rms_dbfs, peak_dbfs) = active_window_metrics(&samples);
    let target = target_rms_dbfs.clamp(MIN_TARGET_RMS_DBFS, MAX_TARGET_RMS_DBFS);
    let mut correction = rms_dbfs.map_or(0.0, |rms| {
        (target - rms).clamp(-MAX_GAIN_CORRECTION_DB, MAX_GAIN_CORRECTION_DB)
    });

    if let Some(peak) = peak_dbfs {
        correction = correction.min(SAFETY_CEILING_DB - peak);
    }

    let gain = gain_from_db(correction);

    for sample in &mut samples {
        *sample = (*sample * gain).clamp(-1.0, 1.0);
    }

    let quantized = quantized_samples(&samples);
    let (rms_dbfs, peak_dbfs) = active_window_metrics(&quantized);
    let wav = encode_wav_16(&samples, plan.sample_rate, None);

    Ok(SfxVariantWav {
        wav,
        samples,
        rms_dbfs,
        peak_dbfs,
    })
}

#[tauri::command(rename = "export.sfx_variants")]
pub async fn export_sfx_variants(
    app: tauri::AppHandle,
    guard: State<'_, Mutex<PathGuard>>,
    request: ExportSfxVariantsRequest,
) -> Result<Option<ExportSfxVariantsResult>, CommandError> {
    if request.plans.is_empty() || request.plans.len() > MAX_SFX_PLANS {
        return Err(CommandError::service(format!(
            "sfx export takes 1..{MAX_SFX_PLANS} plans"
        )));
    }

    if request
        .target_rms_dbfs
        .is_some_and(|target| !target.is_finite())
    {
        return Err(CommandError::service(
            "targetRmsDbfs must be a finite number",
        ));
    }

    if let Some(credits) = &request.credits {
        let printable = credits
            .chars()
            .all(|character| character == '\n' || !character.is_control());

        if credits.chars().count() > MAX_CREDITS_CHARS || !printable {
            return Err(CommandError::service(format!(
                "credits must be at most {MAX_CREDITS_CHARS} printable characters"
            )));
        }
    }

    let directory = match &request.folder {
        Some(named) => {
            let path = Path::new(named);

            if path.is_absolute() {
                crate::filesystem::ensure_directory(path).map_err(|error| {
                    CommandError::service(format!("cannot create {}: {error}", path.display()))
                })?;
            }

            guard.lock().map_err(lock_error)?.register_named(named)?
        }
        None => {
            let picked = rfd::AsyncFileDialog::new()
                .set_title("Choose a folder for the SFX variants")
                .pick_folder()
                .await;
            let Some(folder) = picked else {
                return Ok(None);
            };

            guard
                .lock()
                .map_err(lock_error)?
                .register_user_selected_directory(folder.path().to_path_buf())?
        }
    };
    let base = safe_base_name(&request.base_name);

    if request.folder.is_some() && !request.overwrite {
        let taken = (0..request.plans.len())
            .map(|index| directory.join(variant_file_name(&base, index, request.format)))
            .find(|path| path.exists());

        if let Some(path) = taken {
            return Err(CommandError::service(format!(
                "{} already exists; pass overwrite to replace it or choose another name",
                path.display()
            )));
        }
    }

    let target = request.target_rms_dbfs.unwrap_or(DEFAULT_TARGET_RMS_DBFS);
    let output_dir = directory.clone();
    let plans = request.plans;
    let credits = request.credits;
    let format = request.format;
    let content_root = crate::commands::content::app_content_root(&app);
    let files = tauri::async_runtime::spawn_blocking(
        move || -> Result<Vec<ExportSfxVariantFile>, String> {
            let mut files = Vec::with_capacity(plans.len());

            for (index, plan) in plans.iter().enumerate() {
                let rendered = render_sfx_variant_wav(plan, target, content_root.clone())?;
                let path = output_dir.join(variant_file_name(&base, index, format));
                let (rms_dbfs, peak_dbfs) = (rendered.rms_dbfs, rendered.peak_dbfs);

                atomic_write(&path, &format.bytes(rendered)?)
                    .map_err(|error| format!("cannot write {}: {error}", path.display()))?;
                files.push(ExportSfxVariantFile {
                    path: path.to_string_lossy().into_owned(),
                    rms_dbfs,
                    peak_dbfs,
                });
            }

            if let Some(credits) = credits {
                let path = output_dir.join(format!("{base}_CREDITS.txt"));

                atomic_write(&path, format!("{credits}\n").as_bytes())
                    .map_err(|error| format!("cannot write {}: {error}", path.display()))?;
            }

            Ok(files)
        },
    )
    .await
    .map_err(|error| CommandError::service(format!("sfx export worker failed: {error}")))?
    .map_err(CommandError::service)?;

    Ok(Some(ExportSfxVariantsResult {
        directory: directory.to_string_lossy().into_owned(),
        files,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use nodaw_dsp::plan::{
        MasterPlan, PlanEvent, PlanEventKind, TempoMap, TrackPlan, INTERNAL_SAMPLE_RATE,
        PLAN_VERSION,
    };
    use nodaw_dsp::zzfx::{zzfx_plan, ZzfxParams};

    fn one_shot_plan() -> RenderPlan {
        RenderPlan {
            version: PLAN_VERSION,
            engine: "test".into(),
            gen: 1,
            sample_rate: INTERNAL_SAMPLE_RATE,
            duration_frames: 24_000,
            tempo_map: TempoMap {
                bpm: 120.0,
                changes: Vec::new(),
                meters: None,
            },
            tracks: vec![TrackPlan {
                id: "sfx".into(),
                instrument: zzfx_plan(ZzfxParams::default(), 0.0),
                gain_db: 0.0,
                pan: 0.0,
                mute: false,
                solo: false,
                bus: "master".into(),
                sends: Vec::new(),
                inserts: Vec::new(),
            }],
            buses: Vec::new(),
            master: MasterPlan {
                gain_db: 0.0,
                inserts: Vec::new(),
            },
            events: vec![PlanEvent {
                frame: 0,
                kind: PlanEventKind::NoteOn {
                    track: "sfx".into(),
                    id: 1,
                    pitch: 60,
                    velocity: 100,
                    articulation: None,
                    glide: false,
                },
            }],
            automation: Vec::new(),
            dependencies: Vec::new(),
            hash: "sfx-export-test".into(),
        }
    }

    #[test]
    fn renders_a_level_matched_one_shot_wav() {
        let rendered = render_sfx_variant_wav(&one_shot_plan(), -18.0, None).expect("render");

        assert_eq!(&rendered.wav[0..4], b"RIFF");
        assert!(rendered.wav.windows(4).any(|window| window == b"data"));
        let rms = rendered.rms_dbfs.expect("active window");
        let peak = rendered.peak_dbfs.expect("active window");

        assert!((rms - -18.0).abs() < 3.0, "RMS {rms} misses the target");
        assert!(
            peak <= SAFETY_CEILING_DB + 0.1,
            "peak {peak} above the ceiling"
        );
    }

    #[test]
    fn respects_the_plan_length_bound() {
        let mut plan = one_shot_plan();

        plan.duration_frames = MAX_SFX_DURATION_FRAMES + 1;

        assert!(render_sfx_variant_wav(&plan, -18.0, None).is_err());
    }

    #[test]
    fn keeps_silent_renders_finite() {
        let mut plan = one_shot_plan();

        plan.events.clear();

        let rendered = render_sfx_variant_wav(&plan, -18.0, None).expect("render");

        assert!(!rendered.wav.is_empty());
        assert_eq!(rendered.rms_dbfs, None);
        assert_eq!(rendered.peak_dbfs, None);
    }

    #[test]
    fn sanitises_the_base_name() {
        assert_eq!(safe_base_name(""), "sfx");
        assert_eq!(safe_base_name("  "), "sfx");
        assert_eq!(safe_base_name("../evil"), "evil");
        assert_eq!(safe_base_name("Coin Pickup.wav"), "Coin Pickup");
        assert_eq!(safe_base_name("..."), "sfx");
        assert_eq!(
            safe_base_name(&"x".repeat(200)).chars().count(),
            MAX_BASE_NAME_CHARS
        );
    }
}

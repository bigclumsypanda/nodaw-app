use std::path::Path;
use std::sync::Arc;
use std::sync::Mutex;

use nodaw_dsp::analysis::{loudness, true_peak_16x};
use nodaw_dsp::export::{
    render_loop_calibrated_with_factories, LoopExport, LoopExportOptions, LoudnessCalibration,
};
use nodaw_dsp::factories::DefaultInstrumentFactory;
use nodaw_dsp::plan::RenderPlan;
use nodaw_dsp::traits::EngineFactories;
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::commands::format_export::AudioFormat;
use crate::filesystem::atomic_write;
use crate::security::error::CommandError;
use crate::security::path_guard::PathGuard;

const DEFAULT_LOOP_NAME: &str = "loop";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExportLoopRequest {
    pub plan: RenderPlan,
    pub from_frame: u64,
    pub period_frames: u64,
    #[serde(default)]
    pub warmup_periods: Option<u32>,
    #[serde(default)]
    pub max_periods: Option<u32>,
    #[serde(default)]
    pub suggested_name: Option<String>,
    #[serde(default)]
    pub format: Option<String>,
    #[serde(default)]
    pub target_lufs: Option<f32>,
    #[serde(default)]
    pub credits: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportLoopResult {
    pub path: String,
    pub format: String,
    pub period_frames: u64,
    pub periods_rendered: u32,
    pub steady_state: bool,
    pub policy: String,
    pub seam_junction_delta: f32,
    pub seam_natural_step: f32,
    pub seam_period_rms: f32,
    pub seam_level: f32,
    pub integrated_lufs: Option<f32>,
    pub true_peak_db: Option<f32>,
    pub sample_peak: f32,
    pub loudness_target_lufs: Option<f32>,
    pub loudness_gain_db: Option<f32>,
    pub loudness_correction_db: Option<f32>,
    pub warnings: Vec<String>,
    pub bytes: u32,
    pub credits: Option<String>,
}

const MAX_CREDITS_BYTES: usize = 16 * 1024;

const LOUDNESS_TARGET_TOLERANCE_LUFS: f32 = 1.5;

pub(crate) fn safe_credits(value: Option<String>) -> Option<String> {
    let mut text = value?.trim().to_owned();

    if text.is_empty() {
        return None;
    }

    while text.len() > MAX_CREDITS_BYTES {
        text.pop();
    }

    Some(text)
}

fn lock_error(_: std::sync::PoisonError<std::sync::MutexGuard<'_, PathGuard>>) -> CommandError {
    CommandError::service("path guard lock is poisoned")
}

pub(crate) fn safe_suggested_name(value: Option<String>, extension: &str) -> String {
    let candidate = value
        .as_deref()
        .map(Path::new)
        .and_then(Path::file_name)
        .and_then(|name| name.to_str())
        .filter(|name| !name.is_empty())
        .unwrap_or(DEFAULT_LOOP_NAME);
    let suffix = format!(".{extension}");

    if candidate.to_ascii_lowercase().ends_with(&suffix) {
        candidate.to_owned()
    } else if let Some(stem) = candidate.rsplit_once('.').map(|(stem, _)| stem) {
        format!("{stem}{suffix}")
    } else {
        format!("{candidate}{suffix}")
    }
}

pub fn render_loop_file(
    request: &ExportLoopRequest,
    format: AudioFormat,
    factories: EngineFactories,
) -> Result<(Vec<u8>, LoopExport, LoudnessCalibration), String> {
    let options = LoopExportOptions {
        warmup_periods: request
            .warmup_periods
            .unwrap_or(nodaw_dsp::export::loop_render::DEFAULT_WARMUP_PERIODS),
        max_periods: request
            .max_periods
            .unwrap_or(nodaw_dsp::export::loop_render::DEFAULT_MAX_PERIODS),
    };
    let (exported, calibration) = render_loop_calibrated_with_factories(
        &request.plan,
        request.from_frame,
        request.period_frames,
        options,
        request.target_lufs,
        factories,
    )?;
    let credits = safe_credits(request.credits.clone());
    let bytes = format.encode(
        &exported.samples,
        request.plan.sample_rate,
        Some(request.period_frames as u32),
        credits.as_deref(),
    )?;

    Ok((bytes, exported, calibration))
}

pub fn summarize_export(
    path: String,
    format: AudioFormat,
    bytes: u32,
    exported: &LoopExport,
    decoded: &[f32],
    calibration: &LoudnessCalibration,
    credits: Option<String>,
) -> ExportLoopResult {
    let measured = loudness::measure(decoded, 48_000.0);
    let true_peak_db = loudness::linear_to_db(true_peak_16x(decoded, 2));
    let mut warnings = Vec::new();

    if let Some(true_peak) = true_peak_db {
        if true_peak > -0.3 {
            warnings.push(format!(
                "true peak {true_peak:.2} dBFS is above the -0.30 dBFS ceiling"
            ));
        }
    }

    if let Some(target) = calibration.target_lufs {
        if calibration.before_gain_db.is_none() {
            warnings.push(
                "the plan has no mastering loudness stage; the loudness target was not applied"
                    .into(),
            );
        } else if let Some(integrated) = measured.integrated_lufs {
            if (integrated - target).abs() > LOUDNESS_TARGET_TOLERANCE_LUFS {
                warnings.push(format!(
                    "integrated {integrated:.1} LUFS misses the {target:.0} LUFS target"
                ));
            }
        }
    }

    if exported.policy == nodaw_dsp::export::LoopPolicy::Crossfade {
        warnings.push(
            "the state never repeated exactly; a short crossfade was applied and reported".into(),
        );
    }

    ExportLoopResult {
        path,
        format: format.id().into(),
        period_frames: exported.period_frames,
        periods_rendered: exported.periods_rendered,
        steady_state: exported.steady_state,
        policy: match exported.policy {
            nodaw_dsp::export::LoopPolicy::SteadyState => "steady-state".into(),
            nodaw_dsp::export::LoopPolicy::Crossfade => "crossfade".into(),
        },
        seam_junction_delta: exported.seam.junction_delta,
        seam_natural_step: exported.seam.natural_step,
        seam_period_rms: exported.seam.period_rms,
        seam_level: exported.seam.level,
        integrated_lufs: measured.integrated_lufs,
        true_peak_db,
        sample_peak: measured.sample_peak,
        loudness_target_lufs: calibration.target_lufs,
        loudness_gain_db: calibration.after_gain_db,
        loudness_correction_db: calibration.correction_db(),
        warnings,
        bytes,
        credits,
    }
}

pub(crate) fn verify_plan_packs(root: &std::path::Path, plan: &RenderPlan) -> Result<(), String> {
    let store = crate::content::ContentStore::new(root.to_path_buf());
    let packs = store.list().unwrap_or_default();

    for dependency in &plan.dependencies {
        let Some(pack) = packs.iter().find(|pack| pack.id == dependency.id) else {
            continue;
        };

        if dependency
            .hash
            .as_deref()
            .is_some_and(|hash| hash != pack.hash)
        {
            return Err(format!(
                "content pack `{}` does not match the hash pinned by the project; reinstall the pinned version",
                dependency.id
            ));
        }

        if !crate::content::verified::verify_remembered(&store, root, &dependency.id)? {
            let changed = store.verify(&dependency.id)?.issues.len();

            return Err(format!(
                "content pack `{}` failed verification ({changed} file(s) changed); reinstall it before exporting",
                dependency.id
            ));
        }
    }

    Ok(())
}

#[tauri::command(rename = "export.loop")]
pub async fn export_loop(
    app: tauri::AppHandle,
    guard: State<'_, Mutex<PathGuard>>,
    request: ExportLoopRequest,
) -> Result<Option<ExportLoopResult>, CommandError> {
    let format = AudioFormat::parse(request.format.as_deref()).map_err(CommandError::service)?;
    let picked = rfd::AsyncFileDialog::new()
        .add_filter(format.filter_name(), &[format.extension()])
        .set_file_name(safe_suggested_name(
            request.suggested_name.clone(),
            format.extension(),
        ))
        .save_file()
        .await;
    let Some(file) = picked else {
        return Ok(None);
    };
    let (resolved, factories, content_root) = {
        let mut guard = guard.lock().map_err(lock_error)?;
        let resolved = guard.register_user_selected_file(file.path().to_path_buf())?;
        let content_root = crate::commands::content::resolve_content_root(&guard).ok();
        let defaults = EngineFactories::default();

        (
            resolved,
            crate::plugin_host::wrap(
                EngineFactories {
                    instruments: Arc::new(DefaultInstrumentFactory::exporting(
                        content_root.clone(),
                    )),
                    effects: defaults.effects,
                },
                &crate::plugin_host::plugins(),
                crate::plugin_host::Mode::Offline,
            ),
            content_root,
        )
    };
    let expected_extension = format.extension();

    if !resolved
        .extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| extension.eq_ignore_ascii_case(expected_extension))
    {
        return Err(CommandError::service(format!(
            "loop export requires a .{expected_extension} file"
        )));
    }

    let credits = safe_credits(request.credits.clone());
    let (bytes, exported, calibration) = tauri::async_runtime::spawn_blocking(move || {
        crate::commands::export_progress::reporting(&app, || {
            if let Some(root) = content_root.as_deref() {
                verify_plan_packs(root, &request.plan)?;
            }

            crate::plugin_host::retrying(|| render_loop_file(&request, format, factories.clone()))
        })
    })
    .await
    .map_err(|error| CommandError::service(format!("export worker failed: {error}")))?
    .map_err(CommandError::service)?;

    atomic_write(&resolved, &bytes)?;

    let decoded = format
        .decoded(&exported.samples, &bytes)
        .map_err(CommandError::service)?;

    Ok(Some(summarize_export(
        resolved.to_string_lossy().into_owned(),
        format,
        bytes.len() as u32,
        &exported,
        &decoded,
        &calibration,
        credits,
    )))
}

#[cfg(test)]
pub(crate) mod test_support {
    pub(crate) fn pack_fixture(root: &std::path::Path) -> String {
        use std::fs;

        let pack = root.join("pack-a");
        let sfz = b"<region> sample=a.wav\n";
        let sample = b"RIFF0000WAVE";

        fs::create_dir_all(&pack).expect("pack");
        fs::write(pack.join("a.sfz"), sfz).expect("sfz");
        fs::write(pack.join("a.wav"), sample).expect("sample");

        let hash = |bytes: &[u8]| {
            use sha2::{Digest, Sha256};

            let mut hasher = Sha256::new();

            hasher.update(bytes);

            format!("{:x}", hasher.finalize())
        };
        let manifest = serde_json::json!({
            "format": { "id": "nodaw/pack", "version": 1 },
            "id": "pack-a",
            "name": "Pack A",
            "version": "1.0.0",
            "license": { "id": "CC0-1.0", "author": "Tester", "source": "https://example.com/pack" },
            "files": [
                { "path": "a.sfz", "sha256": hash(sfz), "bytes": sfz.len() },
                { "path": "a.wav", "sha256": hash(sample), "bytes": sample.len() }
            ],
            "instruments": [
                { "id": "pack-a/one", "name": "One", "path": "a.sfz", "roles": ["keys"], "tags": ["t"], "description": "A test." }
            ]
        });

        fs::write(pack.join("pack.json"), manifest.to_string()).expect("manifest");

        crate::content::ContentStore::new(root.to_path_buf())
            .list()
            .expect("list")
            .into_iter()
            .find(|pack| pack.id == "pack-a")
            .expect("pack")
            .hash
    }
}

#[cfg(test)]
mod tests {
    use super::test_support::pack_fixture;
    use super::*;

    fn request() -> ExportLoopRequest {
        ExportLoopRequest {
            plan: nodaw_dsp::testing::fixture_plan(),
            from_frame: 0,
            period_frames: 24_000,
            warmup_periods: Some(1),
            max_periods: Some(2),
            suggested_name: None,
            format: None,
            target_lufs: None,
            credits: None,
        }
    }

    fn decode_wav_16(bytes: &[u8]) -> Vec<f32> {
        let data = bytes
            .windows(4)
            .position(|window| window == b"data")
            .expect("data chunk")
            + 8;

        bytes[data..]
            .chunks_exact(2)
            .map(|pair| i16::from_le_bytes([pair[0], pair[1]]) as f32 / 32_767.0)
            .collect()
    }

    #[test]
    fn renders_a_loop_wav_with_smpl_metadata() {
        let (wav, exported, _) =
            render_loop_file(&request(), AudioFormat::Wav16, EngineFactories::default())
                .expect("loop");

        assert_eq!(&wav[0..4], b"RIFF");
        assert!(wav.windows(4).any(|window| window == b"smpl"));
        assert_eq!(exported.samples.len(), 24_000 * 2);
        assert!(wav.len() > exported.samples.len() * 2);
    }

    #[test]
    fn summarizes_the_written_file_with_loudness_and_true_peak() {
        let (wav, exported, calibration) =
            render_loop_file(&request(), AudioFormat::Wav16, EngineFactories::default())
                .expect("loop");
        let decoded = AudioFormat::Wav16
            .decoded(&exported.samples, &wav)
            .expect("decode");
        let result = summarize_export(
            "loop.wav".into(),
            AudioFormat::Wav16,
            wav.len() as u32,
            &exported,
            &decoded,
            &calibration,
            None,
        );

        assert_eq!(result.path, "loop.wav");
        assert_eq!(result.format, "wav16");
        assert!(result.integrated_lufs.is_some(), "no integrated loudness");
        assert!(result.true_peak_db.is_some(), "no true peak");
        assert!(result.sample_peak > 0.0, "silent fixture");

        let true_peak_linear = 10f32.powf(result.true_peak_db.unwrap_or(-99.0) / 20.0);

        assert!(
            true_peak_linear >= result.sample_peak * 0.99,
            "true peak {} dB is below the sample peak {}",
            result.true_peak_db.unwrap_or(-99.0),
            result.sample_peak
        );
        assert!(!result.warnings.is_empty() || result.true_peak_db.unwrap_or(-99.0) <= -0.3);
    }

    #[test]
    fn export_verification_rejects_tampered_and_repinned_packs() {
        use std::fs;

        let root = std::env::temp_dir().join(format!("nodaw-export-packs-{}", std::process::id()));

        let _ = fs::remove_dir_all(&root);

        let hash = pack_fixture(&root);
        let plan = nodaw_dsp::testing::fixture_plan();
        let mut plan = plan;

        plan.dependencies = vec![nodaw_dsp::plan::DependencyRef {
            id: "pack-a".into(),
            version: "1.0.0".into(),
            hash: Some(hash.clone()),
        }];

        assert!(verify_plan_packs(&root, &plan).is_ok());

        let mut repinned = plan.clone();

        repinned.dependencies[0].hash = Some("deadbeef".into());

        let error = verify_plan_packs(&root, &repinned).expect_err("repinned pack");

        assert!(error.contains("pinned"), "{error}");

        fs::write(root.join("pack-a/a.wav"), b"RIFF1111WAVE").expect("tamper");

        let error = verify_plan_packs(&root, &plan).expect_err("tampered pack");

        assert!(error.contains("failed verification"), "{error}");

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn writes_credits_into_the_icmt_chunk() {
        let mut request = request();

        request.credits = Some("Salamander Grand Piano — CC-BY-3.0, Alexander Holm".into());

        let (wav, exported, calibration) =
            render_loop_file(&request, AudioFormat::Wav16, EngineFactories::default())
                .expect("loop");
        let credits = safe_credits(request.credits.clone());
        let decoded = AudioFormat::Wav16
            .decoded(&exported.samples, &wav)
            .expect("decode");
        let result = summarize_export(
            "loop.wav".into(),
            AudioFormat::Wav16,
            wav.len() as u32,
            &exported,
            &decoded,
            &calibration,
            credits,
        );
        let list = wav
            .windows(4)
            .position(|window| window == b"LIST")
            .expect("LIST chunk");
        let declared = u32::from_le_bytes([wav[4], wav[5], wav[6], wav[7]]) as usize;

        assert_eq!(declared, wav.len() - 8, "RIFF size must match the file");
        assert!(wav.windows(4).any(|window| window == b"ICMT"));
        assert!(wav[list..]
            .windows(12)
            .any(|window| window == b"Salamander G"));
        assert_eq!(
            result.credits.as_deref(),
            Some("Salamander Grand Piano — CC-BY-3.0, Alexander Holm")
        );
    }

    #[test]
    fn decoded_loop_export_meets_the_streaming_target() {
        #[derive(serde::Deserialize)]
        struct ExampleFixture {
            plan: RenderPlan,
            #[serde(rename = "loop")]
            loop_range: LoopRange,
        }

        #[derive(serde::Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct LoopRange {
            from_frame: u64,
            period_frames: u64,
        }

        let fixture: ExampleFixture = serde_json::from_str(include_str!(
            "../../../tests/Application/Audio/Config/example-plan.fixture.json"
        ))
        .expect("example plan fixture parses");
        let request = ExportLoopRequest {
            plan: fixture.plan,
            from_frame: fixture.loop_range.from_frame,
            period_frames: fixture.loop_range.period_frames / 2,
            warmup_periods: Some(1),
            max_periods: Some(2),
            suggested_name: None,
            format: None,
            target_lufs: Some(-14.0),
            credits: None,
        };
        let (wav, exported, calibration) =
            render_loop_file(&request, AudioFormat::Wav16, EngineFactories::default())
                .expect("example loop renders");

        assert_eq!(&wav[0..4], b"RIFF");
        assert_eq!(&wav[8..12], b"WAVE");
        let samples = decode_wav_16(&wav);
        let measured = loudness::measure(&samples, 48_000.0);
        let integrated = measured.integrated_lufs.unwrap_or(f32::NAN);
        let engine_peak_db = loudness::linear_to_db(measured.true_peak).unwrap_or(f32::NAN);
        let reference_peak_db =
            loudness::linear_to_db(true_peak_16x(&samples, 2)).unwrap_or(f32::NAN);
        let summary = summarize_export(
            "loop.wav".into(),
            AudioFormat::Wav16,
            wav.len() as u32,
            &exported,
            &samples,
            &calibration,
            None,
        );

        println!(
            "[nodaw] decoded loop export: {integrated:.2} LUFS, engine {engine_peak_db:.2} dBTP, 16x {reference_peak_db:.2} dBTP (summary {:.2} LUFS / {:.2} dBTP, gain {:?} -> {:?})",
            summary.integrated_lufs.unwrap_or(f32::NAN),
            summary.true_peak_db.unwrap_or(f32::NAN),
            calibration.before_gain_db,
            calibration.after_gain_db,
        );

        assert!(
            (integrated - -14.0).abs() <= 0.5,
            "decoded integrated {integrated:.2} LUFS misses the streaming target"
        );
        assert!(
            reference_peak_db <= -1.0,
            "decoded true peak {reference_peak_db:.2} dBTP (16x)"
        );
        assert!(
            engine_peak_db <= -1.0,
            "decoded true peak {engine_peak_db:.2} dBTP (engine)"
        );
        assert_eq!(summary.loudness_target_lufs, Some(-14.0));
        assert!(summary.loudness_gain_db.is_some(), "no calibrated gain");
        assert!(summary.loudness_correction_db.is_some(), "no correction");
        assert!(
            summary
                .warnings
                .iter()
                .all(|warning| !warning.contains("misses")),
            "calibrated export still reports a target miss: {:?}",
            summary.warnings
        );
        assert!(
            (summary.true_peak_db.unwrap_or(f32::NAN) - reference_peak_db).abs() < 0.05,
            "summary uses a different true-peak measurement: {:?} vs {reference_peak_db:.3}",
            summary.true_peak_db
        );
        assert!(
            (summary.integrated_lufs.unwrap_or(f32::NAN) - integrated).abs() < 0.05,
            "summary and decoded integrated loudness disagree"
        );
    }

    #[test]
    fn a_plan_without_a_loudness_stage_reports_the_missing_target() {
        let mut request = request();

        request.target_lufs = Some(-14.0);

        let (wav, exported, calibration) =
            render_loop_file(&request, AudioFormat::Wav16, EngineFactories::default())
                .expect("loop");
        let decoded = AudioFormat::Wav16
            .decoded(&exported.samples, &wav)
            .expect("decode");
        let summary = summarize_export(
            "loop.wav".into(),
            AudioFormat::Wav16,
            wav.len() as u32,
            &exported,
            &decoded,
            &calibration,
            None,
        );

        assert_eq!(calibration.target_lufs, Some(-14.0));
        assert_eq!(calibration.before_gain_db, None);
        assert!(!calibration.recalibrated);
        assert!(
            summary
                .warnings
                .iter()
                .any(|warning| warning.contains("no mastering loudness stage")),
            "missing-stage warning absent: {:?}",
            summary.warnings
        );
    }

    #[test]
    fn flac_and_ogg_loop_exports_carry_their_containers() {
        let (flac, _, _) =
            render_loop_file(&request(), AudioFormat::Flac, EngineFactories::default())
                .expect("flac loop");

        assert_eq!(&flac[0..4], b"fLaC");

        let (ogg, exported, calibration) =
            render_loop_file(&request(), AudioFormat::Ogg, EngineFactories::default())
                .expect("ogg loop");
        let decoded = AudioFormat::Ogg
            .decoded(&exported.samples, &ogg)
            .expect("decode");
        let summary = summarize_export(
            "loop.ogg".into(),
            AudioFormat::Ogg,
            ogg.len() as u32,
            &exported,
            &decoded,
            &calibration,
            None,
        );

        assert_eq!(&ogg[0..4], b"OggS");
        assert!(summary.integrated_lufs.is_some(), "decoded Ogg is silent");
        assert_eq!(summary.format, "ogg");
    }

    #[test]
    fn sanitises_the_suggested_name() {
        assert_eq!(safe_suggested_name(None, "wav"), "loop.wav");
        assert_eq!(
            safe_suggested_name(Some("../evil".into()), "wav"),
            "evil.wav"
        );
        assert_eq!(
            safe_suggested_name(Some("Forest theme".into()), "wav"),
            "Forest theme.wav"
        );
        assert_eq!(
            safe_suggested_name(Some("Forest theme.wav".into()), "flac"),
            "Forest theme.flac"
        );
        assert_eq!(
            safe_suggested_name(Some("stem.pack.ogg".into()), "ogg"),
            "stem.pack.ogg"
        );
    }
}

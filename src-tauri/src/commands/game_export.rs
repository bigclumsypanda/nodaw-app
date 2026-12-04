use std::collections::BTreeSet;
use std::path::Path;
use std::sync::Mutex;

use nodaw_dsp::analysis::{loudness, true_peak_16x};
use nodaw_dsp::export::{
    render_loop_calibrated_with_factories, render_loop_with_factories, LoopExportOptions,
};
use nodaw_dsp::plan::RenderPlan;
use nodaw_dsp::traits::EngineFactories;
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::commands::export::{safe_credits, verify_plan_packs};
use crate::commands::format_export::AudioFormat;
use crate::commands::stems_export::stem_factories;
use crate::filesystem::atomic_write;
use crate::security::error::CommandError;
use crate::security::path_guard::PathGuard;

const GAME_FORMATS: [AudioFormat; 2] = [AudioFormat::Wav16, AudioFormat::Ogg];
const MAX_GAME_PERIOD_FRAMES: u64 = 48_000 * 120;
const COMBINATION_TOLERANCE_LUFS: f32 = 1.5;
const GAME_TRUE_PEAK_CEILING_DB: f32 = -1.0;
const MAX_ENUMERATED_LAYERS: usize = 6;

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GameVersionRequest {
    pub name: String,
    #[serde(default)]
    pub muted_tracks: Vec<String>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GameLayerRequest {
    pub name: String,
    pub track: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GameExportRequest {
    pub plan: RenderPlan,
    pub from_frame: u64,
    pub period_frames: u64,
    #[serde(default)]
    pub format: Option<String>,
    #[serde(default)]
    pub target_lufs: Option<f32>,
    #[serde(default)]
    pub versions: Vec<GameVersionRequest>,
    #[serde(default)]
    pub layers: Vec<GameLayerRequest>,
    #[serde(default)]
    pub tempo_bpm: Option<f64>,
    #[serde(default)]
    pub meter_num: Option<u8>,
    #[serde(default)]
    pub meter_den: Option<u8>,
    #[serde(default)]
    pub credits: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameExportFile {
    pub name: String,
    pub kind: String,
    pub path: String,
    pub relative: String,
    pub frames: u64,
    pub integrated_lufs: Option<f32>,
    pub true_peak_db: Option<f32>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameExportResult {
    pub directory: String,
    pub manifest_path: String,
    pub files: Vec<GameExportFile>,
    pub warnings: Vec<String>,
}

fn lock_error(_: std::sync::PoisonError<std::sync::MutexGuard<'_, PathGuard>>) -> CommandError {
    CommandError::service("path guard lock is poisoned")
}

fn safe_name(value: &str) -> String {
    let mut name = String::with_capacity(value.len());

    for character in value.chars() {
        if character.is_ascii_alphanumeric() {
            name.push(character.to_ascii_lowercase());
        } else if !name.ends_with('-') {
            name.push('-');
        }
    }

    let name = name.trim_matches('-');

    if name.is_empty() {
        "part".to_string()
    } else {
        name.chars().take(64).collect()
    }
}

fn solo_plan(plan: &RenderPlan, keep: &BTreeSet<&str>) -> RenderPlan {
    let mut solo = plan.clone();

    for track in &mut solo.tracks {
        track.mute = !keep.contains(track.id.as_str());
    }

    solo
}

fn measured(samples: &[f32], format: AudioFormat, encoded: &[u8]) -> (Option<f32>, Option<f32>) {
    let decoded = format
        .decoded(samples, encoded)
        .unwrap_or_else(|_| samples.to_vec());
    let metrics = loudness::measure(&decoded, 48_000.0);

    (
        metrics.integrated_lufs,
        loudness::linear_to_db(true_peak_16x(&decoded, 2)),
    )
}

fn render_loop(
    plan: &RenderPlan,
    from_frame: u64,
    period_frames: u64,
    target_lufs: Option<f32>,
    factories: EngineFactories,
) -> Result<
    (
        Vec<f32>,
        nodaw_dsp::export::LoudnessCalibration,
        bool,
        &'static str,
    ),
    String,
> {
    let options = LoopExportOptions::default();
    let (exported, calibration) = render_loop_calibrated_with_factories(
        plan,
        from_frame,
        period_frames,
        options,
        target_lufs,
        factories,
    )?;
    let policy = match exported.policy {
        nodaw_dsp::export::LoopPolicy::SteadyState => "steady-state",
        nodaw_dsp::export::LoopPolicy::Crossfade => "crossfade",
    };

    Ok((exported.samples, calibration, exported.steady_state, policy))
}

#[allow(clippy::too_many_arguments)]
fn write_loop(
    directory: &Path,
    subdirectory: &str,
    name: &str,
    kind: &str,
    samples: &[f32],
    format: AudioFormat,
    period_frames: u64,
    credits: Option<&str>,
    overwritten: &mut u32,
) -> Result<GameExportFile, String> {
    let folder = directory.join(subdirectory);

    std::fs::create_dir_all(&folder)
        .map_err(|error| format!("cannot create {}: {error}", folder.display()))?;

    let file_name = format!("{}.{}", safe_name(name), format.extension());
    let path = folder.join(file_name);
    let relative = format!(
        "{subdirectory}/{}",
        path.file_name().expect("file name").to_string_lossy()
    );
    let encoded = format.encode(samples, 48_000, Some(period_frames as u32), credits)?;
    let (integrated_lufs, true_peak_db) = measured(samples, format, &encoded);

    if path.exists() {
        *overwritten += 1;
    }

    atomic_write(&path, &encoded)
        .map_err(|error| format!("cannot write {}: {error}", path.display()))?;

    Ok(GameExportFile {
        name: name.to_string(),
        kind: kind.to_string(),
        path: path.to_string_lossy().into_owned(),
        relative,
        frames: (samples.len() / 2) as u64,
        integrated_lufs,
        true_peak_db,
    })
}

fn decoded_written(
    file: &GameExportFile,
    format: AudioFormat,
    original: &[f32],
) -> Result<Vec<f32>, String> {
    let bytes =
        std::fs::read(&file.path).map_err(|error| format!("cannot read {}: {error}", file.path))?;

    format.decoded(original, &bytes)
}

fn checked_combinations(
    base: &[f32],
    layers: &[GameLayerRequest],
    layer_samples: &[Vec<f32>],
    target_lufs: Option<f32>,
    warnings: &mut Vec<String>,
) -> Vec<serde_json::Value> {
    let count = layers.len();
    let mut masks: Vec<u32> = Vec::new();

    if count <= MAX_ENUMERATED_LAYERS {
        masks.extend(1..(1u32 << count));
    } else {
        masks.extend((0..count).map(|index| 1u32 << index));
        masks.push((1u32 << count) - 1);
        warnings.push(format!(
            "{count} layers is above the enumeration cap of {MAX_ENUMERATED_LAYERS}; single layers and the full set were checked"
        ));
    }

    let mut results = Vec::with_capacity(masks.len());

    for mask in masks {
        let mut sum = base.to_vec();
        let mut names = Vec::new();

        for (index, layer) in layers.iter().enumerate() {
            if mask & (1u32 << index) == 0 {
                continue;
            }

            for (mixed, contribution) in sum.iter_mut().zip(&layer_samples[index]) {
                *mixed += contribution;
            }

            names.push(layer.name.clone());
        }

        let metrics = loudness::measure(&sum, 48_000.0);
        let true_peak_db = loudness::linear_to_db(true_peak_16x(&sum, 2));
        let label = names.join(" + ");

        if let Some(peak) = true_peak_db {
            if peak > GAME_TRUE_PEAK_CEILING_DB {
                warnings.push(format!(
                    "base + {label} true peak {peak:.2} dBTP is above the {GAME_TRUE_PEAK_CEILING_DB:.0} dBTP ceiling"
                ));
            }
        }

        if let (Some(target), Some(integrated)) = (target_lufs, metrics.integrated_lufs) {
            if (integrated - target).abs() > COMBINATION_TOLERANCE_LUFS {
                warnings.push(format!(
                    "base + {label} lands at {integrated:.1} LUFS, {:.1} LU from the {target:.0} LUFS target",
                    (integrated - target).abs()
                ));
            }
        }

        results.push(serde_json::json!({
            "layers": names,
            "integratedLufs": metrics.integrated_lufs,
            "truePeakDb": true_peak_db,
        }));
    }

    results
}

pub fn render_game_export(
    request: &GameExportRequest,
    factories: EngineFactories,
    directory: &Path,
    format: AudioFormat,
) -> Result<GameExportResult, String> {
    if request.period_frames == 0 || request.period_frames > MAX_GAME_PERIOD_FRAMES {
        return Err(format!(
            "loop period must be 1..{MAX_GAME_PERIOD_FRAMES} frames (max 120 s)"
        ));
    }

    if !GAME_FORMATS.contains(&format) {
        return Err("game export writes wav16 or ogg (engine-importable loop metadata)".into());
    }

    let credits = safe_credits(request.credits.clone());
    let mut warnings = Vec::new();
    let mut files = Vec::new();
    let mut overwritten = 0u32;

    let versions: Vec<GameVersionRequest> = if request.versions.is_empty() {
        vec![GameVersionRequest {
            name: "full".into(),
            muted_tracks: Vec::new(),
        }]
    } else {
        request.versions.clone()
    };
    let mut version_measurements = Vec::new();

    for version in &versions {
        let keep: BTreeSet<&str> = request
            .plan
            .tracks
            .iter()
            .map(|track| track.id.as_str())
            .filter(|id| !version.muted_tracks.iter().any(|muted| muted == id))
            .collect();
        let plan = solo_plan(&request.plan, &keep);
        let (samples, calibration, steady_state, policy) = render_loop(
            &plan,
            request.from_frame,
            request.period_frames,
            request.target_lufs,
            factories.clone(),
        )?;

        if policy == "crossfade" {
            warnings.push(format!(
                "version `{}` never repeated exactly; a short crossfade was applied and reported",
                version.name
            ));
        }

        let file = write_loop(
            directory,
            "versions",
            &version.name,
            "version",
            &samples,
            format,
            request.period_frames,
            credits.as_deref(),
            &mut overwritten,
        )?;

        if let Some(peak) = file.true_peak_db {
            if peak > GAME_TRUE_PEAK_CEILING_DB {
                warnings.push(format!(
                    "version `{}` true peak {peak:.2} dBTP is above the {GAME_TRUE_PEAK_CEILING_DB:.0} dBTP ceiling",
                    version.name
                ));
            }
        }

        version_measurements.push(serde_json::json!({
            "name": version.name,
            "file": file.relative,
            "mode": "exclusive",
            "integratedLufs": file.integrated_lufs,
            "truePeakDb": file.true_peak_db,
            "loudnessGainDb": calibration.after_gain_db,
            "steadyState": steady_state,
            "policy": policy,
        }));
        files.push(file);
    }

    let mut layer_measurements = Vec::new();
    let mut combination_measurements = Vec::new();
    let mut base_measurement: Option<serde_json::Value> = None;

    if !request.layers.is_empty() {
        let layer_tracks: BTreeSet<&str> = request
            .layers
            .iter()
            .map(|layer| layer.track.as_str())
            .collect();
        let base_keep: BTreeSet<&str> = request
            .plan
            .tracks
            .iter()
            .map(|track| track.id.as_str())
            .filter(|id| !layer_tracks.contains(id))
            .collect();
        let base_plan = solo_plan(&request.plan, &base_keep);
        let (base_samples, calibration, base_steady, base_policy) = render_loop(
            &base_plan,
            request.from_frame,
            request.period_frames,
            request.target_lufs,
            factories.clone(),
        )?;

        if base_policy == "crossfade" {
            warnings.push(
                "the base layer never repeated exactly; a short crossfade was applied and reported"
                    .into(),
            );
        }

        let shared_gain_db = calibration.after_gain_db.unwrap_or(0.0);
        let base_file = write_loop(
            directory,
            "layers",
            "base",
            "base",
            &base_samples,
            format,
            request.period_frames,
            credits.as_deref(),
            &mut overwritten,
        )?;

        let decoded_base = decoded_written(&base_file, format, &base_samples)?;

        base_measurement = Some(serde_json::json!({
            "file": base_file.relative,
            "mode": "additive",
            "integratedLufs": base_file.integrated_lufs,
            "truePeakDb": base_file.true_peak_db,
            "loudnessGainDb": calibration.after_gain_db,
            "steadyState": base_steady,
            "policy": base_policy,
        }));
        files.push(base_file);

        let mut decoded_layers: Vec<Vec<f32>> = Vec::with_capacity(request.layers.len());

        for layer in &request.layers {
            let keep: BTreeSet<&str> = base_keep
                .iter()
                .copied()
                .chain(std::iter::once(layer.track.as_str()))
                .collect();
            let mut gain_plan = solo_plan(&request.plan, &keep);

            nodaw_dsp::export::set_master_loudness_gain(&mut gain_plan, shared_gain_db);

            let mixed = render_loop_with_factories(
                &gain_plan,
                request.from_frame,
                request.period_frames,
                LoopExportOptions::default(),
                factories.clone(),
            )
            .map_err(|error| error.to_string())?
            .samples;

            if mixed.len() != base_samples.len() {
                return Err("layer render length differs from the base".into());
            }

            let contribution: Vec<f32> = mixed
                .iter()
                .zip(base_samples.iter())
                .map(|(mixed, base)| mixed - base)
                .collect();
            let file = write_loop(
                directory,
                "layers",
                &layer.name,
                "layer",
                &contribution,
                format,
                request.period_frames,
                credits.as_deref(),
                &mut overwritten,
            )?;

            layer_measurements.push(serde_json::json!({
                "name": layer.name,
                "track": layer.track,
                "file": file.relative,
                "mode": "additive",
                "integratedLufs": file.integrated_lufs,
                "truePeakDb": file.true_peak_db,
            }));
            decoded_layers.push(decoded_written(&file, format, &contribution)?);
            files.push(file);
        }

        combination_measurements = checked_combinations(
            &decoded_base,
            &request.layers,
            &decoded_layers,
            request.target_lufs,
            &mut warnings,
        );
    }

    if overwritten > 0 {
        warnings.push(format!("{overwritten} existing file(s) were overwritten"));
    }

    let tempo_bpm = request
        .tempo_bpm
        .filter(|bpm| *bpm > 0.0)
        .unwrap_or(request.plan.tempo_map.bpm);
    let meter_num = request.meter_num.unwrap_or(4).max(1);
    let meter_den = request.meter_den.unwrap_or(4).max(1);
    let seconds = request.period_frames as f64 / 48_000.0;
    let beats = seconds * tempo_bpm / 60.0;
    let bars = (beats / f64::from(meter_num)).round() as u64;
    let manifest = serde_json::json!({
        "format": { "id": "nodaw/game-export", "version": 1 },
        "tempoBpm": tempo_bpm,
        "meter": format!("{meter_num}/{meter_den}"),
        "bars": bars,
        "loop": {
            "startFrame": 0,
            "periodFrames": request.period_frames,
            "seconds": seconds,
            "codec": format.id(),
            "gen": request.plan.gen,
            "planHash": request.plan.hash,
        },
        "versions": version_measurements,
        "base": base_measurement,
        "layers": layer_measurements,
        "combinations": combination_measurements,
        "files": files.iter().map(|file| file.relative.clone()).collect::<Vec<_>>(),
        "credits": credits,
        "importers": { "godot": "importers/godot_import.gd", "unity": "importers/UnityGameAudio.cs" },
    });
    let manifest_path = directory.join("manifest.json");

    atomic_write(
        &manifest_path,
        format!(
            "{}\n",
            serde_json::to_string_pretty(&manifest).map_err(|error| error.to_string())?
        )
        .as_bytes(),
    )
    .map_err(|error| format!("cannot write manifest: {error}"))?;

    let importers = directory.join("importers");

    std::fs::create_dir_all(&importers)
        .map_err(|error| format!("cannot create {}: {error}", importers.display()))?;
    atomic_write(
        &importers.join("godot_import.gd"),
        GODOT_IMPORTER.as_bytes(),
    )
    .map_err(|error| format!("cannot write the Godot importer: {error}"))?;
    atomic_write(
        &importers.join("UnityGameAudio.cs"),
        UNITY_IMPORTER.as_bytes(),
    )
    .map_err(|error| format!("cannot write the Unity importer: {error}"))?;

    Ok(GameExportResult {
        directory: directory.to_string_lossy().into_owned(),
        manifest_path: manifest_path.to_string_lossy().into_owned(),
        files,
        warnings,
    })
}

#[tauri::command(rename = "export.game")]
pub async fn export_game(
    app: tauri::AppHandle,
    guard: State<'_, Mutex<PathGuard>>,
    request: GameExportRequest,
) -> Result<Option<GameExportResult>, CommandError> {
    let format = AudioFormat::parse(request.format.as_deref()).map_err(CommandError::service)?;
    let picked = rfd::AsyncFileDialog::new()
        .set_title("Choose a folder for the game export")
        .pick_folder()
        .await;
    let Some(folder) = picked else {
        return Ok(None);
    };
    let (directory, factories, content_root) = {
        let mut guard = guard.lock().map_err(lock_error)?;
        let directory = guard.register_user_selected_directory(folder.path().to_path_buf())?;
        let content_root = crate::commands::content::resolve_content_root(&guard).ok();

        (
            directory,
            stem_factories(content_root.clone()),
            content_root,
        )
    };
    let result = tauri::async_runtime::spawn_blocking(move || {
        crate::commands::export_progress::reporting(&app, || {
            if let Some(root) = content_root.as_deref() {
                verify_plan_packs(root, &request.plan)?;
            }

            render_game_export(&request, factories, &directory, format)
        })
    })
    .await
    .map_err(|error| CommandError::service(format!("game export worker failed: {error}")))?
    .map_err(CommandError::service)?;

    Ok(Some(result))
}

const GODOT_IMPORTER: &str = include_str!("game_export/godot_import.gd");

const UNITY_IMPORTER: &str = include_str!("game_export/UnityGameAudio.cs");

#[cfg(test)]
mod tests;

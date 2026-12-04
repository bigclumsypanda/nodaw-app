use std::path::Path;
use std::sync::atomic::AtomicBool;
use std::sync::Mutex;

use midly::num::u4;
use nodaw_dsp::export::{render_stems_to_dir, StemExportSummary};
use nodaw_dsp::offline::{OfflineRenderOptions, SampleFormat};
use nodaw_dsp::plan::RenderPlan;
use nodaw_dsp::traits::EngineFactories;
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::commands::export::{safe_credits, safe_suggested_name, verify_plan_packs};
use crate::commands::handoff::{
    frame_to_seconds, has_tempo_changes, linear_volume, tempo_points, track_bus_id, HandoffMarker,
};
use crate::commands::midi_export::{render_track_midi, track_channels, MidiTimeSignature};
use crate::commands::stems_export::stem_factories;
use crate::filesystem::atomic_write;
use crate::security::error::CommandError;
use crate::security::path_guard::PathGuard;

const HANDOFF_TAIL_SECONDS: f32 = 5.0;
const HANDOFF_BLOCK_FRAMES: usize = 4_096;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExportReaperRequest {
    pub plan: RenderPlan,
    #[serde(default)]
    pub markers: Vec<HandoffMarker>,
    #[serde(default)]
    pub time_signature: Option<MidiTimeSignature>,
    #[serde(default)]
    pub suggested_name: Option<String>,
    #[serde(default)]
    pub credits: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportReaperResult {
    pub directory: String,
    pub project_path: String,
    pub stems: usize,
    pub midi_files: usize,
    pub markers: usize,
}

fn lock_error(_: std::sync::PoisonError<std::sync::MutexGuard<'_, PathGuard>>) -> CommandError {
    CommandError::service("path guard lock is poisoned")
}

fn file_name_of(path: &Path) -> String {
    path.file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default()
}

fn rpp_text(value: &str) -> String {
    value
        .chars()
        .map(|character| match character {
            '"' => '\'',
            character if character.is_control() => ' ',
            character => character,
        })
        .collect()
}

fn guid_for(index: usize) -> String {
    let seed = (index as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15);
    let a = seed ^ 0x4E4F_4441_5700_0000;

    format!(
        "{{{:08X}-{:04X}-{:04X}-{:04X}-{:012X}}}",
        (a >> 32) as u32,
        (a >> 16) as u16,
        a as u16,
        (seed >> 48) as u16,
        seed & 0xFFFF_FFFF_FFFF
    )
}

fn item(
    out: &mut String,
    position: f64,
    length: f64,
    name: &str,
    source: &str,
    file: &str,
    muted: bool,
) {
    out.push_str("    <ITEM\n");
    out.push_str(&format!("      POSITION {position:.6}\n"));
    out.push_str(&format!("      LENGTH {length:.6}\n"));
    out.push_str("      LOOP 0\n");
    out.push_str(&format!("      MUTE {} 0\n", u8::from(muted)));
    out.push_str(&format!("      NAME \"{}\"\n", rpp_text(name)));
    out.push_str(&format!("      <SOURCE {source}\n"));
    out.push_str(&format!("        FILE \"{}\"\n", rpp_text(file)));
    out.push_str("      >\n");
    out.push_str("    >\n");
}

pub fn build_rpp(
    request: &ExportReaperRequest,
    stems: &StemExportSummary,
    midi_files: &[(String, String)],
    seconds: f64,
) -> String {
    let plan = &request.plan;
    let meter = request.time_signature.unwrap_or(MidiTimeSignature {
        numerator: 4,
        denominator: 4,
    });
    let timestamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_secs())
        .unwrap_or(0);
    let mut out = String::new();

    out.push_str(&format!("<REAPER_PROJECT 0.1 \"7.0\" {timestamp}\n"));
    out.push_str("  SAMPLERATE 48000 0 0\n");
    out.push_str(&format!(
        "  TEMPO {:.6} {} {}\n",
        plan.tempo_map.bpm,
        meter.numerator.max(1),
        meter.denominator.max(1)
    ));

    if has_tempo_changes(plan) {
        out.push_str("  <TEMPOENVEX\n");
        out.push_str(&format!("    EGUID {}\n", guid_for(usize::MAX)));
        out.push_str("    ACT 1 -1\n");
        out.push_str("    VIS 1 0 1\n");
        out.push_str("    LANEHEIGHT 0 0\n");
        out.push_str("    ARM 0\n");
        out.push_str("    DEFSHAPE 1 -1 -1\n");

        for (frame, bpm) in tempo_points(plan) {
            out.push_str(&format!(
                "    PT {:.6} {:.6} 1\n",
                frame_to_seconds(frame),
                bpm
            ));
        }

        out.push_str("  >\n");
    }

    for (index, marker) in request.markers.iter().enumerate() {
        let id = index + 1;
        let start = frame_to_seconds(marker.frame);
        let end = frame_to_seconds(marker.end_frame.max(marker.frame));

        out.push_str(&format!(
            "  MARKER {id} {start:.6} \"{}\" 1 0 1 B {} 0\n",
            rpp_text(&marker.name),
            guid_for(index)
        ));
        out.push_str(&format!("  MARKER {id} {end:.6} \"\" 1\n"));
    }

    let stem_for = |kind: &str, id: &str| {
        stems
            .files
            .iter()
            .find(|file| file.kind == kind && file.id == id)
            .map(|file| file_name_of(&file.path))
    };
    let stem_seconds = frame_to_seconds(stems.frames).max(seconds);

    for track in &plan.tracks {
        let plays_stem =
            track_bus_id(plan, track).is_none() && stem_for("track", &track.id).is_some();

        out.push_str("  <TRACK\n");
        out.push_str(&format!("    NAME \"{}\"\n", rpp_text(&track.id)));
        out.push_str(&format!(
            "    VOLPAN {:.6} {:.6} -1 -1 1\n",
            if plays_stem {
                1.0
            } else {
                linear_volume(track.gain_db)
            },
            if plays_stem { 0.0 } else { track.pan }
        ));
        out.push_str(&format!("    MUTESOLO {} 0 0\n", u8::from(track.mute)));

        if let Some(stem) = stem_for("track", &track.id) {
            item(
                &mut out,
                0.0,
                stem_seconds,
                &format!("{} stem", track.id),
                "WAVE",
                &format!("stems/{stem}"),
                track_bus_id(plan, track).is_some(),
            );
        }

        if let Some((_, midi)) = midi_files.iter().find(|(id, _)| id == &track.id) {
            item(
                &mut out,
                0.0,
                seconds,
                &format!("{} midi", track.id),
                "MIDI",
                &format!("midi/{midi}"),
                false,
            );
        }

        out.push_str("  >\n");
    }

    for bus in &plan.buses {
        let plays_stem = stem_for("bus", &bus.id).is_some();

        out.push_str("  <TRACK\n");
        out.push_str(&format!("    NAME \"{}\"\n", rpp_text(&bus.id)));
        out.push_str(&format!(
            "    VOLPAN {:.6} {:.6} -1 -1 1\n",
            if plays_stem {
                1.0
            } else {
                linear_volume(bus.gain_db)
            },
            if plays_stem { 0.0 } else { bus.pan }
        ));
        out.push_str(&format!("    MUTESOLO {} 0 0\n", u8::from(bus.mute)));

        if let Some(stem) = stem_for("bus", &bus.id) {
            item(
                &mut out,
                0.0,
                stem_seconds,
                &format!("{} return", bus.id),
                "WAVE",
                &format!("stems/{stem}"),
                false,
            );
        }

        out.push_str("  >\n");
    }

    if let Some(stem) = stem_for("master", "master") {
        out.push_str("  <TRACK\n");
        out.push_str("    NAME \"master (reference)\"\n");
        out.push_str("    VOLPAN 1.000000 0.000000 -1 -1 1\n");
        out.push_str("    MUTESOLO 1 0 0\n");
        item(
            &mut out,
            0.0,
            stem_seconds,
            "mastered mix",
            "WAVE",
            &format!("stems/{stem}"),
            false,
        );
        out.push_str("  >\n");
    }

    out.push_str(">\n");

    out
}

pub fn build_reaper_project(
    request: &ExportReaperRequest,
    factories: EngineFactories,
    directory: &Path,
) -> Result<ExportReaperResult, String> {
    let plan = &request.plan;
    let seconds = frame_to_seconds(plan.duration_frames);

    if seconds <= 0.0 {
        return Err("the plan has no duration to hand off".into());
    }

    std::fs::create_dir_all(directory)
        .map_err(|error| format!("cannot create {}: {error}", directory.display()))?;

    let credits = safe_credits(request.credits.clone());
    let cancel = AtomicBool::new(false);
    let options = OfflineRenderOptions {
        block_frames: HANDOFF_BLOCK_FRAMES,
        max_tail_seconds: HANDOFF_TAIL_SECONDS,
    };
    let stems_dir = directory.join("stems");

    std::fs::create_dir_all(&stems_dir)
        .map_err(|error| format!("cannot create {}: {error}", stems_dir.display()))?;

    let stems = render_stems_to_dir(
        plan,
        options,
        factories,
        SampleFormat::I24,
        &stems_dir,
        credits.as_deref(),
        &cancel,
    )
    .map_err(|error| error.to_string())?;

    let midi_dir = directory.join("midi");

    std::fs::create_dir_all(&midi_dir)
        .map_err(|error| format!("cannot create {}: {error}", midi_dir.display()))?;

    let channels = track_channels(plan);
    let mut midi_files = Vec::with_capacity(plan.tracks.len());

    for (index, track) in plan.tracks.iter().enumerate() {
        let bytes = render_track_midi(plan, &track.id, u4::new(channels[index] & 0x0F))?;
        let stem_name = stems
            .files
            .iter()
            .find(|file| file.kind == "track" && file.id == track.id)
            .map(|file| {
                file.path
                    .file_stem()
                    .map(|stem| stem.to_string_lossy().into_owned())
                    .unwrap_or_else(|| format!("track-{:02}", index + 1))
            })
            .unwrap_or_else(|| format!("track-{:02}", index + 1));
        let midi_name = format!("{stem_name}.mid");
        let path = midi_dir.join(&midi_name);

        atomic_write(&path, &bytes)
            .map_err(|error| format!("cannot write {}: {error}", path.display()))?;
        midi_files.push((track.id.clone(), midi_name));
    }

    let project = build_rpp(request, &stems, &midi_files, seconds);
    let project_name = safe_suggested_name(request.suggested_name.clone(), "rpp");
    let project_path = directory.join(project_name);

    atomic_write(&project_path, project.as_bytes())
        .map_err(|error| format!("cannot write {}: {error}", project_path.display()))?;

    Ok(ExportReaperResult {
        directory: directory.to_string_lossy().into_owned(),
        project_path: project_path.to_string_lossy().into_owned(),
        stems: stems.files.len(),
        midi_files: midi_files.len(),
        markers: request.markers.len(),
    })
}

#[tauri::command(rename = "export.reaper")]
pub async fn export_reaper(
    app: tauri::AppHandle,
    guard: State<'_, Mutex<PathGuard>>,
    request: ExportReaperRequest,
) -> Result<Option<ExportReaperResult>, CommandError> {
    let picked = rfd::AsyncFileDialog::new()
        .set_title("Choose a folder for the Reaper project")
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

            build_reaper_project(&request, factories, &directory)
        })
    })
    .await
    .map_err(|error| CommandError::service(format!("Reaper worker failed: {error}")))?
    .map_err(CommandError::service)?;

    Ok(Some(result))
}

#[cfg(test)]
mod tests;

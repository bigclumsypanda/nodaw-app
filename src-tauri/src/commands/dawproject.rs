use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::sync::Mutex;

use nodaw_dsp::export::{render_stems_to_dir, StemExportSummary};
use nodaw_dsp::offline::{OfflineRenderOptions, SampleFormat};
use nodaw_dsp::plan::RenderPlan;
use nodaw_dsp::traits::EngineFactories;
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::commands::export::{safe_credits, safe_suggested_name, verify_plan_packs};
use crate::commands::handoff::{
    escape_xml, frame_to_beats, frame_to_seconds, handoff_notes, has_tempo_changes, linear_volume,
    normalized_pan, project_beats, stem_warp_points, tempo_points, track_bus_id, HandoffMarker,
    IdGen,
};
use crate::commands::midi_export::MidiTimeSignature;
use crate::commands::stems_export::stem_factories;
use crate::security::error::CommandError;
use crate::security::path_guard::PathGuard;

const HANDOFF_TAIL_SECONDS: f32 = 5.0;
const HANDOFF_BLOCK_FRAMES: usize = 4_096;

struct ScratchDir {
    path: PathBuf,
}

impl ScratchDir {
    fn create() -> Result<Self, String> {
        static TEMP_SEQUENCE: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let path = std::env::temp_dir().join(format!(
            "nodaw-dawproject-{}-{}",
            std::process::id(),
            TEMP_SEQUENCE.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
        ));

        let _ = std::fs::remove_dir_all(&path);
        std::fs::create_dir_all(&path)
            .map_err(|error| format!("cannot create {}: {error}", path.display()))?;

        Ok(Self { path })
    }

    fn path(&self) -> &Path {
        &self.path
    }
}

impl Drop for ScratchDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.path);
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExportDawprojectRequest {
    pub plan: RenderPlan,
    #[serde(default)]
    pub markers: Vec<HandoffMarker>,
    #[serde(default)]
    pub time_signature: Option<MidiTimeSignature>,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub suggested_name: Option<String>,
    #[serde(default)]
    pub credits: Option<String>,
    #[serde(default)]
    pub tags: crate::commands::song_tags::SongTags,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportDawprojectResult {
    pub path: String,
    pub bytes: u64,
    pub tracks: usize,
    pub audio_files: usize,
    pub markers: usize,
    pub warnings: Vec<String>,
}

fn lock_error(_: std::sync::PoisonError<std::sync::MutexGuard<'_, PathGuard>>) -> CommandError {
    CommandError::service("path guard lock is poisoned")
}

fn part_path(path: &Path) -> PathBuf {
    let mut name = path
        .file_name()
        .map(std::ffi::OsStr::to_os_string)
        .unwrap_or_default();

    name.push(".part");

    path.with_file_name(name)
}

struct LaneIds {
    track: String,
    channel: String,
    mute: String,
    pan: String,
    volume: String,
    notes_lane: String,
    notes_clips: String,
    notes: String,
    audio_lane: String,
    audio_clips: String,
    audio_inner_clips: String,
    warps: String,
    audio: String,
}

impl LaneIds {
    fn new(ids: &mut IdGen) -> Self {
        Self {
            track: ids.next(),
            channel: ids.next(),
            mute: ids.next(),
            pan: ids.next(),
            volume: ids.next(),
            notes_lane: ids.next(),
            notes_clips: ids.next(),
            notes: ids.next(),
            audio_lane: ids.next(),
            audio_clips: ids.next(),
            audio_inner_clips: ids.next(),
            warps: ids.next(),
            audio: ids.next(),
        }
    }
}

fn channel_xml(
    out: &mut String,
    ids: &LaneIds,
    role: &str,
    destination: Option<&str>,
    gain_db: f32,
    pan: f32,
    mute: bool,
) {
    let destination = destination
        .map(|id| format!(" destination=\"{id}\""))
        .unwrap_or_default();

    out.push_str(&format!(
        "      <Channel audioChannels=\"2\"{destination} role=\"{role}\" solo=\"false\" id=\"{}\">\n",
        ids.channel
    ));
    out.push_str(&format!(
        "        <Mute value=\"{mute}\" id=\"{}\" name=\"Mute\"/>\n",
        ids.mute
    ));
    out.push_str(&format!(
        "        <Pan max=\"1.000000\" min=\"0.000000\" unit=\"normalized\" value=\"{:.6}\" id=\"{}\" name=\"Pan\"/>\n",
        normalized_pan(pan),
        ids.pan
    ));
    out.push_str(&format!(
        "        <Volume max=\"2.000000\" min=\"0.000000\" unit=\"linear\" value=\"{:.6}\" id=\"{}\" name=\"Volume\"/>\n",
        linear_volume(gain_db),
        ids.volume
    ));
    out.push_str("      </Channel>\n");
}

fn audio_lane_xml(
    out: &mut String,
    ids: &LaneIds,
    file_name: &str,
    enabled: bool,
    warps: &[(f64, f64)],
) {
    let enable = if enabled { "" } else { " enable=\"false\"" };
    let last = warps.last().copied().unwrap_or((0.0, 0.0));

    out.push_str(&format!(
        "      <Lanes track=\"{}\" id=\"{}\">\n",
        ids.track, ids.audio_lane
    ));
    out.push_str(&format!("        <Clips id=\"{}\">\n", ids.audio_clips));
    out.push_str(&format!(
        "          <Clip time=\"0.0\" duration=\"{:.6}\"{enable} playStart=\"0.0\">\n",
        last.0
    ));
    out.push_str(&format!(
        "            <Clips id=\"{}\">\n",
        ids.audio_inner_clips
    ));
    out.push_str(&format!(
        "              <Clip time=\"0.0\" duration=\"{:.6}\" contentTimeUnit=\"beats\" playStart=\"0.0\">\n",
        last.0
    ));
    out.push_str(&format!(
        "                <Warps contentTimeUnit=\"seconds\" timeUnit=\"beats\" id=\"{}\">\n",
        ids.warps
    ));
    out.push_str(&format!(
        "                  <Audio algorithm=\"stretch\" channels=\"2\" duration=\"{:.6}\" sampleRate=\"48000\" id=\"{}\">\n",
        last.1, ids.audio
    ));
    out.push_str(&format!(
        "                    <File path=\"audio/{file_name}\"/>\n"
    ));
    out.push_str("                  </Audio>\n");

    for (beats, seconds) in warps {
        out.push_str(&format!(
            "                  <Warp time=\"{beats:.6}\" contentTime=\"{seconds:.6}\"/>\n"
        ));
    }

    out.push_str("                </Warps>\n");
    out.push_str("              </Clip>\n");
    out.push_str("            </Clips>\n");
    out.push_str("          </Clip>\n");
    out.push_str("        </Clips>\n");
    out.push_str("      </Lanes>\n");
}

fn file_name_of(path: &Path) -> String {
    path.file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default()
}

pub fn build_xml(
    request: &ExportDawprojectRequest,
    stems: &StemExportSummary,
    total_beats: f64,
    regions: &[crate::commands::dawproject_clips::RegionFile],
) -> (String, String) {
    let plan = &request.plan;
    let notes = handoff_notes(plan);
    let mut ids = IdGen::new();
    let tempo_id = ids.next();
    let meter_id = ids.next();
    let track_ids: Vec<LaneIds> = plan.tracks.iter().map(|_| LaneIds::new(&mut ids)).collect();
    let bus_ids: Vec<LaneIds> = plan.buses.iter().map(|_| LaneIds::new(&mut ids)).collect();
    let master_ids = LaneIds::new(&mut ids);
    let arrangement_id = ids.next();
    let arrangement_lanes_id = ids.next();
    let markers_id = ids.next();
    let tempo_automation_id = ids.next();
    let warps = stem_warp_points(plan, stems.frames);
    let stem_for = |kind: &str, id: &str| {
        stems
            .files
            .iter()
            .find(|file| file.kind == kind && file.id == id)
            .map(|file| file_name_of(&file.path))
    };
    let mut project = String::new();

    project.push_str("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n");
    project.push_str("<Project version=\"1.0\">\n");
    project.push_str(&format!(
        "  <Application name=\"NoDAW\" version=\"{}\"/>\n",
        env!("CARGO_PKG_VERSION")
    ));

    let bpm = plan.tempo_map.bpm;
    let meter = request.time_signature.unwrap_or(MidiTimeSignature {
        numerator: 4,
        denominator: 4,
    });

    project.push_str("  <Transport>\n");
    project.push_str(&format!(
        "    <Tempo max=\"666.000000\" min=\"20.000000\" unit=\"bpm\" value=\"{bpm:.6}\" id=\"{tempo_id}\" name=\"Tempo\"/>\n"
    ));
    project.push_str(&format!(
        "    <TimeSignature denominator=\"{}\" numerator=\"{}\" id=\"{meter_id}\"/>\n",
        meter.denominator.max(1),
        meter.numerator.max(1)
    ));
    project.push_str("  </Transport>\n");

    project.push_str("  <Structure>\n");

    for (index, track) in plan.tracks.iter().enumerate() {
        let lane_ids = &track_ids[index];
        let destination = match track_bus_id(plan, track) {
            Some(bus_id) => bus_ids
                .iter()
                .zip(plan.buses.iter())
                .find(|(_, bus)| bus.id == bus_id)
                .map(|(ids, _)| ids.channel.clone())
                .unwrap_or_else(|| master_ids.channel.clone()),
            None => master_ids.channel.clone(),
        };
        let plays_stem =
            track_bus_id(plan, track).is_none() && stem_for("track", &track.id).is_some();

        project.push_str(&format!(
            "    <Track contentType=\"audio notes\" loaded=\"true\" id=\"{}\" name=\"{}\">\n",
            lane_ids.track,
            escape_xml(&track.id)
        ));
        channel_xml(
            &mut project,
            lane_ids,
            "regular",
            Some(&destination),
            if plays_stem { 0.0 } else { track.gain_db },
            if plays_stem { 0.0 } else { track.pan },
            track.mute,
        );
        project.push_str("    </Track>\n");
    }

    for (index, bus) in plan.buses.iter().enumerate() {
        let lane_ids = &bus_ids[index];
        let plays_stem = stem_for("bus", &bus.id).is_some();

        project.push_str(&format!(
            "    <Track contentType=\"audio\" loaded=\"true\" id=\"{}\" name=\"{}\">\n",
            lane_ids.track,
            escape_xml(&bus.id)
        ));
        channel_xml(
            &mut project,
            lane_ids,
            "regular",
            Some(&master_ids.channel),
            if plays_stem { 0.0 } else { bus.gain_db },
            if plays_stem { 0.0 } else { bus.pan },
            bus.mute,
        );
        project.push_str("    </Track>\n");
    }

    project.push_str(&format!(
        "    <Track contentType=\"audio notes\" loaded=\"true\" id=\"{}\" name=\"Master (reference)\">\n",
        master_ids.track
    ));
    channel_xml(
        &mut project,
        &master_ids,
        "master",
        None,
        plan.master.gain_db,
        0.0,
        false,
    );
    project.push_str("    </Track>\n");
    project.push_str("  </Structure>\n");

    project.push_str(&format!("  <Arrangement id=\"{arrangement_id}\">\n"));
    project.push_str(&format!(
        "    <Lanes timeUnit=\"beats\" id=\"{arrangement_lanes_id}\">\n"
    ));

    for (index, track) in plan.tracks.iter().enumerate() {
        let lane_ids = &track_ids[index];
        let track_notes: Vec<_> = notes.iter().filter(|note| note.track == track.id).collect();

        project.push_str(&format!(
            "      <Lanes track=\"{}\" id=\"{}\">\n",
            lane_ids.track, lane_ids.notes_lane
        ));
        project.push_str(&format!(
            "        <Clips id=\"{}\">\n",
            lane_ids.notes_clips
        ));
        project.push_str(&format!(
            "          <Clip time=\"0.0\" duration=\"{total_beats:.6}\" playStart=\"0.0\">\n"
        ));

        let track_points = points::track_points(plan, &track.id);
        let channel = track_notes.first().map_or(0, |note| note.channel);

        if !track_points.is_empty() {
            project.push_str(&format!("            <Lanes id=\"{}\">\n", ids.next()));
        }

        project.push_str(&format!("            <Notes id=\"{}\">\n", lane_ids.notes));

        for note in track_notes {
            let start = frame_to_beats(plan, note.start_frame);
            let end = frame_to_beats(plan, note.end_frame);
            let velocity = f64::from(note.velocity) / 127.0;

            project.push_str(&format!(
                "              <Note time=\"{start:.6}\" duration=\"{:.6}\" channel=\"{}\" key=\"{}\" vel=\"{velocity:.6}\" rel=\"{velocity:.6}\"/>\n",
                (end - start).max(0.0),
                note.channel,
                note.key
            ));
        }

        project.push_str("            </Notes>\n");

        if !track_points.is_empty() {
            points::points_xml(
                &mut project,
                &track_points,
                channel,
                &mut ids,
                "            ",
            );
            project.push_str("            </Lanes>\n");
        }

        project.push_str("          </Clip>\n");
        project.push_str("        </Clips>\n");
        project.push_str("      </Lanes>\n");

        if let Some(file_name) = stem_for("track", &track.id) {
            let enabled = track_bus_id(plan, track).is_none();

            audio_lane_xml(&mut project, lane_ids, &file_name, enabled, &warps);
        }

        crate::commands::dawproject_clips::lane_xml(
            &mut project,
            plan,
            &track.id,
            &lane_ids.track,
            &mut ids,
            regions,
        );
    }

    for (index, bus) in plan.buses.iter().enumerate() {
        if let Some(file_name) = stem_for("bus", &bus.id) {
            audio_lane_xml(&mut project, &bus_ids[index], &file_name, true, &warps);
        }
    }

    if let Some(file_name) = stem_for("master", "master") {
        audio_lane_xml(&mut project, &master_ids, &file_name, false, &warps);
    }

    project.push_str("    </Lanes>\n");

    if !request.markers.is_empty() {
        project.push_str(&format!("    <Markers id=\"{markers_id}\">\n"));

        for marker in &request.markers {
            project.push_str(&format!(
                "      <Marker time=\"{:.6}\" name=\"{}\"/>\n",
                frame_to_beats(plan, marker.frame),
                escape_xml(&marker.name)
            ));
        }

        project.push_str("    </Markers>\n");
    }

    if has_tempo_changes(plan) {
        project.push_str(&format!(
            "    <TempoAutomation unit=\"bpm\" timeUnit=\"beats\" id=\"{tempo_automation_id}\">\n"
        ));
        project.push_str(&format!("      <Target parameter=\"{tempo_id}\"/>\n"));

        for (frame, bpm) in tempo_points(plan) {
            project.push_str(&format!(
                "      <RealPoint time=\"{:.6}\" value=\"{bpm:.6}\" interpolation=\"hold\"/>\n",
                frame_to_beats(plan, frame)
            ));
        }

        project.push_str("    </TempoAutomation>\n");
    }

    project.push_str("  </Arrangement>\n");
    project.push_str("</Project>\n");

    (project, metadata::metadata_xml(request))
}

pub fn build_dawproject(
    request: &ExportDawprojectRequest,
    factories: EngineFactories,
    path: &Path,
) -> Result<ExportDawprojectResult, String> {
    let plan = &request.plan;
    let total_beats = project_beats(plan);
    let total_seconds = frame_to_seconds(plan.duration_frames);

    if total_beats <= 0.0 || total_seconds <= 0.0 {
        return Err("the plan has no duration to hand off".into());
    }

    let temp = ScratchDir::create()?;

    let credits = safe_credits(request.credits.clone());
    let cancel = AtomicBool::new(false);
    let options = OfflineRenderOptions {
        block_frames: HANDOFF_BLOCK_FRAMES,
        max_tail_seconds: HANDOFF_TAIL_SECONDS,
    };
    let stems = render_stems_to_dir(
        plan,
        options,
        factories,
        SampleFormat::I24,
        temp.path(),
        credits.as_deref(),
        &cancel,
    )
    .map_err(|error| error.to_string())?;
    let regions = crate::commands::dawproject_clips::write_regions(
        plan,
        &|path| {
            if path.starts_with("@takes/") {
                return crate::plugin_host::take_clips().load(path);
            }

            nodaw_dsp::sampler::library::PackFileLibrary::sample(path)
                .ok_or_else(|| format!("clip `{path}` is not registered"))
        },
        temp.path(),
    )?;
    let (project_xml, metadata_xml) = build_xml(request, &stems, total_beats, &regions);
    let part = part_path(path);

    {
        let file = std::fs::File::create(&part)
            .map_err(|error| format!("cannot create {}: {error}", part.display()))?;
        let mut zip = zip::ZipWriter::new(file);
        let options = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated);

        zip.start_file("project.xml", options)
            .map_err(|error| format!("cannot write project.xml: {error}"))?;
        zip.write_all(project_xml.as_bytes())
            .map_err(|error| format!("cannot write project.xml: {error}"))?;
        zip.start_file("metadata.xml", options)
            .map_err(|error| format!("cannot write metadata.xml: {error}"))?;
        zip.write_all(metadata_xml.as_bytes())
            .map_err(|error| format!("cannot write metadata.xml: {error}"))?;

        for path in stems
            .files
            .iter()
            .map(|stem| &stem.path)
            .chain(regions.iter().map(|region| &region.file))
        {
            let name = format!("audio/{}", file_name_of(path));
            let mut source = std::fs::File::open(path)
                .map_err(|error| format!("cannot read {}: {error}", path.display()))?;

            zip.start_file(name, options)
                .map_err(|error| format!("cannot add audio: {error}"))?;
            std::io::copy(&mut source, &mut zip)
                .map_err(|error| format!("cannot add audio: {error}"))?;
        }

        zip.finish()
            .map_err(|error| format!("cannot finish the package: {error}"))?;
    }

    if let Err(error) = std::fs::rename(&part, path) {
        let _ = std::fs::remove_file(&part);

        return Err(format!("cannot move the package into place: {error}"));
    }

    let bytes = std::fs::metadata(path)
        .map(|metadata| metadata.len())
        .unwrap_or(0);

    let warnings = Vec::new();

    Ok(ExportDawprojectResult {
        path: path.to_string_lossy().into_owned(),
        bytes,
        tracks: plan.tracks.len() + plan.buses.len() + 1,
        audio_files: stems.files.len() + regions.len(),
        markers: request.markers.len(),
        warnings,
    })
}

#[tauri::command(rename = "export.dawproject")]
pub async fn export_dawproject(
    app: tauri::AppHandle,
    guard: State<'_, Mutex<PathGuard>>,
    request: ExportDawprojectRequest,
) -> Result<Option<ExportDawprojectResult>, CommandError> {
    let picked = rfd::AsyncFileDialog::new()
        .add_filter("DAWproject", &["dawproject"])
        .set_file_name(safe_suggested_name(
            request.suggested_name.clone(),
            "dawproject",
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

        (resolved, stem_factories(content_root.clone()), content_root)
    };

    if !resolved
        .extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| extension.eq_ignore_ascii_case("dawproject"))
    {
        return Err(CommandError::service(
            "DAWproject export requires a .dawproject file",
        ));
    }

    let result = tauri::async_runtime::spawn_blocking(move || {
        crate::commands::export_progress::reporting(&app, || {
            if let Some(root) = content_root.as_deref() {
                verify_plan_packs(root, &request.plan)?;
            }

            build_dawproject(&request, factories, &resolved)
        })
    })
    .await
    .map_err(|error| CommandError::service(format!("DAWproject worker failed: {error}")))?
    .map_err(CommandError::service)?;

    Ok(Some(result))
}

mod points;

mod metadata;
#[cfg(test)]
mod tests;

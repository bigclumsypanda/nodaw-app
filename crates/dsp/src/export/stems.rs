use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

use crate::engine::{Engine, OutputMode, StemSink};
use crate::offline::{OfflineError, OfflineRenderOptions, SampleFormat, WavSink};
use crate::plan::{RenderPlan, INTERNAL_SAMPLE_RATE};
use crate::traits::EngineFactories;

const SILENCE: f32 = crate::tail::TAIL_AUDIBLE;
const MAX_NAME_CHARS: usize = 64;

#[derive(Debug, Default)]
pub struct StemCapture {
    pub tracks: Vec<Vec<f32>>,
    pub buses: Vec<Vec<f32>>,
    pub master_input: Vec<f32>,
    pub master: Vec<f32>,
    pub frames: u64,
}

#[derive(Clone, Debug)]
pub struct StemFile {
    pub kind: String,
    pub id: String,
    pub path: PathBuf,
    pub frames: u64,
    pub peak: f32,
}

#[derive(Clone, Debug)]
pub struct StemExportSummary {
    pub files: Vec<StemFile>,
    pub frames: u64,
    pub warnings: Vec<String>,
}

trait StemCaptureSink: StemSink {
    fn master_output(&mut self, start: u64, samples: &[f32]);
    fn last_loud_frame(&self) -> u64;
    fn take_error(&mut self) -> Option<OfflineError>;
}

pub fn capture_stems(
    plan: &RenderPlan,
    options: OfflineRenderOptions,
    factories: EngineFactories,
    cancel: &AtomicBool,
) -> Result<StemCapture, OfflineError> {
    let track_count = plan.tracks.len();
    let bus_count = plan.buses.len();
    let (sink, _) = drive_stems(plan, options, factories, cancel, |trim, master_trim| {
        Ok(MemoryStemSink::new(
            track_count,
            bus_count,
            trim,
            master_trim,
        ))
    })?;

    Ok(sink.into_capture())
}

pub fn render_stems_to_dir(
    plan: &RenderPlan,
    options: OfflineRenderOptions,
    factories: EngineFactories,
    format: SampleFormat,
    out_dir: &Path,
    credits: Option<&str>,
    cancel: &AtomicBool,
) -> Result<StemExportSummary, OfflineError> {
    let (sink, _) = drive_stems(plan, options, factories, cancel, |trim, master_trim| {
        FileStemSink::create(plan, format, out_dir, credits, trim, master_trim)
    })?;

    sink.finish()
}

pub fn render_mastered_stems_to_dir(
    plan: &RenderPlan,
    options: OfflineRenderOptions,
    factories: EngineFactories,
    format: SampleFormat,
    out_dir: &Path,
    credits: Option<&str>,
    cancel: &AtomicBool,
) -> Result<StemExportSummary, OfflineError> {
    let mut files = Vec::with_capacity(plan.buses.len());
    let mut frames = 0u64;

    for (index, bus) in plan.buses.iter().enumerate() {
        let mut solo = plan.clone();

        for (other, candidate) in solo.buses.iter_mut().enumerate() {
            candidate.mute = other != index;
        }

        let path = out_dir.join(format!("mastered-{}.wav", sanitize(&bus.id)));
        let bus_id = bus.id.clone();
        let (sink, rendered) = drive_stems(
            &solo,
            options,
            factories.clone(),
            cancel,
            |_, master_trim| {
                MasteredSink::create("mastered", &bus_id, path.clone(), format, master_trim)
            },
        )?;

        frames = frames.max(rendered);
        files.push(sink.finish(credits)?);
    }

    Ok(StemExportSummary {
        files,
        frames,
        warnings: Vec::new(),
    })
}

fn drive_stems<S, F>(
    plan: &RenderPlan,
    options: OfflineRenderOptions,
    factories: EngineFactories,
    cancel: &AtomicBool,
    make_sink: F,
) -> Result<(S, u64), OfflineError>
where
    S: StemCaptureSink,
    F: FnOnce(u64, u64) -> Result<S, OfflineError>,
{
    let mut engine = Engine::with_factories(plan, OutputMode::Export, factories)?;

    engine.render_tracks_in_parallel();

    let trim = engine.track_latency_frames() as u64;
    let master_trim = engine.latency_frames() as u64;
    let total = engine.duration_frames() + master_trim;
    let block = options.block_frames.clamp(64, 8_192);
    let mut buffer = vec![0.0f32; block * 2];
    let silence_hold = crate::tail::TAIL_HOLD_FRAMES;
    let max_tail = (options.max_tail_seconds.max(0.0) * INTERNAL_SAMPLE_RATE as f32) as u64;
    let mut sink = make_sink(trim, master_trim)?;
    let mut tail_frames = 0u64;
    let mut frames_written = 0u64;
    let _scope = crate::offline::cancel_scope(cancel);

    crate::offline_progress::report_start(total);

    loop {
        if cancel.load(Ordering::Relaxed) {
            return Err(OfflineError::Cancelled);
        }

        let processed = engine.frame();
        let remaining = total.saturating_sub(processed);
        let frames = if remaining > 0 {
            remaining.min(block as u64) as usize
        } else {
            block
        };
        let slice = &mut buffer[..frames * 2];

        engine.process_with_stems(slice, &mut sink);
        crate::offline::check_engine(&engine)?;
        crate::offline_progress::report_frames(processed + frames as u64);
        sink.master_output(processed, slice);

        if let Some(error) = sink.take_error() {
            return Err(error);
        }

        if processed >= total {
            tail_frames += frames as u64;

            if processed >= sink.last_loud_frame() + silence_hold || tail_frames >= max_tail {
                break;
            }
        }

        frames_written += frames as u64;
    }

    Ok((sink, frames_written))
}

fn trimmed(trim: u64, start: u64, samples: &[f32]) -> &[f32] {
    let skip = trim.saturating_sub(start) as usize;
    let frames = samples.len() / 2;

    if skip >= frames {
        return &[];
    }

    &samples[skip * 2..]
}

fn last_loud_of(slice: &[f32], start: u64, previous: u64) -> u64 {
    match slice.iter().rposition(|sample| sample.abs() >= SILENCE) {
        Some(index) => previous.max(start + (index / 2) as u64),
        None => previous,
    }
}

fn peak_of(slice: &[f32]) -> f32 {
    slice
        .iter()
        .fold(0.0f32, |peak, sample| peak.max(sample.abs()))
}

struct MemoryStemSink {
    trim: u64,
    master_trim: u64,
    tracks: Vec<Vec<f32>>,
    buses: Vec<Vec<f32>>,
    master_input: Vec<f32>,
    master: Vec<f32>,
    last_loud: u64,
}

impl MemoryStemSink {
    fn new(track_count: usize, bus_count: usize, trim: u64, master_trim: u64) -> Self {
        Self {
            trim,
            master_trim,
            tracks: (0..track_count).map(|_| Vec::new()).collect(),
            buses: (0..bus_count).map(|_| Vec::new()).collect(),
            master_input: Vec::new(),
            master: Vec::new(),
            last_loud: 0,
        }
    }

    fn into_capture(self) -> StemCapture {
        let frames = self.master_input.len() as u64 / 2;

        StemCapture {
            tracks: self.tracks,
            buses: self.buses,
            master_input: self.master_input,
            master: self.master,
            frames,
        }
    }

    fn push(target: &mut Vec<f32>, raw: &[f32], slice: &[f32], start: u64, last_loud: &mut u64) {
        *last_loud = last_loud_of(raw, start, *last_loud);

        target.extend_from_slice(slice);
    }
}

impl StemSink for MemoryStemSink {
    fn track_stem(&mut self, track: usize, start: u64, samples: &[f32]) {
        let slice = trimmed(self.trim, start, samples);
        let target = &mut self.tracks[track];

        Self::push(target, samples, slice, start, &mut self.last_loud);
    }

    fn bus_stem(&mut self, bus: usize, start: u64, samples: &[f32]) {
        let slice = trimmed(self.trim, start, samples);
        let target = &mut self.buses[bus];

        Self::push(target, samples, slice, start, &mut self.last_loud);
    }

    fn master_input(&mut self, start: u64, samples: &[f32]) {
        let slice = trimmed(self.trim, start, samples);
        let target = &mut self.master_input;

        Self::push(target, samples, slice, start, &mut self.last_loud);
    }
}

impl StemCaptureSink for MemoryStemSink {
    fn master_output(&mut self, start: u64, samples: &[f32]) {
        let slice = trimmed(self.master_trim, start, samples);

        self.master.extend_from_slice(slice);
    }

    fn last_loud_frame(&self) -> u64 {
        self.last_loud
    }

    fn take_error(&mut self) -> Option<OfflineError> {
        None
    }
}

struct FileStemSink {
    trim: u64,
    master_trim: u64,
    tracks: Vec<StemWriter>,
    buses: Vec<StemWriter>,
    master_input: StemWriter,
    master: StemWriter,
    credits: Option<String>,
    last_loud: u64,
    error: Option<OfflineError>,
}

struct StemWriter {
    kind: String,
    id: String,
    path: PathBuf,
    temp: PathBuf,
    sink: WavSink,
    frames: u64,
    peak: f32,
    pre_existing: bool,
}

fn part_path(path: &Path) -> PathBuf {
    let mut name = path
        .file_name()
        .map(std::ffi::OsStr::to_os_string)
        .unwrap_or_default();

    name.push(".part");

    path.with_file_name(name)
}

impl StemWriter {
    fn create(
        kind: &str,
        id: &str,
        path: PathBuf,
        format: SampleFormat,
    ) -> Result<Self, OfflineError> {
        let temp = part_path(&path);
        let pre_existing = path.exists();

        Ok(Self {
            kind: kind.into(),
            id: id.into(),
            path: path.clone(),
            temp: temp.clone(),
            sink: WavSink::create(&temp, format, INTERNAL_SAMPLE_RATE)?,
            frames: 0,
            peak: 0.0,
            pre_existing,
        })
    }

    fn write(&mut self, trim: u64, start: u64, samples: &[f32]) -> Result<(), OfflineError> {
        let slice = trimmed(trim, start, samples);

        self.frames += (slice.len() / 2) as u64;
        self.peak = self.peak.max(peak_of(slice));
        self.sink.write(slice)
    }

    fn finish(mut self, credits: Option<&str>) -> Result<StemFile, OfflineError> {
        self.sink.finish()?;

        if let Some(credits) = credits {
            if let Err(error) = crate::export::wav::append_info_comment(&self.temp, credits) {
                let _ = std::fs::remove_file(&self.temp);

                return Err(OfflineError::Io(error));
            }
        }

        std::fs::rename(&self.temp, &self.path).map_err(|error| {
            OfflineError::Io(format!(
                "cannot move {} into place: {error}",
                self.path.display()
            ))
        })?;

        Ok(StemFile {
            kind: self.kind,
            id: self.id,
            path: self.path,
            frames: self.frames,
            peak: self.peak,
        })
    }
}

impl FileStemSink {
    fn create(
        plan: &RenderPlan,
        format: SampleFormat,
        out_dir: &Path,
        credits: Option<&str>,
        trim: u64,
        master_trim: u64,
    ) -> Result<Self, OfflineError> {
        let mut used: BTreeSet<String> = BTreeSet::new();
        let mut tracks = Vec::with_capacity(plan.tracks.len());

        for (index, track) in plan.tracks.iter().enumerate() {
            let name = unique_name(
                &mut used,
                format!("track-{:02}-{}.wav", index + 1, sanitize(&track.id)),
            );

            tracks.push(StemWriter::create(
                "track",
                &track.id,
                out_dir.join(name),
                format,
            )?);
        }

        let mut buses = Vec::with_capacity(plan.buses.len());

        for bus in &plan.buses {
            let name = unique_name(&mut used, format!("bus-{}.wav", sanitize(&bus.id)));

            buses.push(StemWriter::create(
                "bus",
                &bus.id,
                out_dir.join(name),
                format,
            )?);
        }

        Ok(Self {
            trim,
            master_trim,
            tracks,
            buses,
            master_input: StemWriter::create(
                "premaster",
                "master",
                out_dir.join(unique_name(&mut used, "premaster.wav".into())),
                format,
            )?,
            master: StemWriter::create(
                "master",
                "master",
                out_dir.join(unique_name(&mut used, "master.wav".into())),
                format,
            )?,
            credits: credits.map(str::to_owned),
            last_loud: 0,
            error: None,
        })
    }

    fn record(&mut self, result: Result<(), OfflineError>) {
        if self.error.is_none() {
            if let Err(error) = result {
                self.error = Some(error);
            }
        }
    }

    fn finish(mut self) -> Result<StemExportSummary, OfflineError> {
        if let Some(error) = self.error.take() {
            return Err(error);
        }

        let frames = self.master_input.frames;
        let directory = self.master_input.path.parent().map(Path::to_path_buf);
        let overwritten = self
            .tracks
            .iter()
            .chain(self.buses.iter())
            .chain([&self.master_input, &self.master])
            .filter(|writer| writer.pre_existing)
            .count();
        let mut files = Vec::with_capacity(self.tracks.len() + self.buses.len() + 2);

        for writer in self.tracks {
            files.push(writer.finish(self.credits.as_deref())?);
        }

        for writer in self.buses {
            files.push(writer.finish(self.credits.as_deref())?);
        }

        files.push(self.master_input.finish(self.credits.as_deref())?);
        files.push(self.master.finish(self.credits.as_deref())?);

        let mut warnings = Vec::new();

        if overwritten > 0 {
            warnings.push(format!(
                "{overwritten} existing stem file(s) were overwritten"
            ));
        }

        if let Some(directory) = directory {
            let manifest = serde_json::json!({
                "format": { "id": "nodaw/stems", "version": 1 },
                "sampleRate": INTERNAL_SAMPLE_RATE,
                "alignment": {
                    "premasterTrimFrames": self.trim,
                    "masterTrimFrames": self.master_trim,
                },
                "files": files.iter().map(|file| serde_json::json!({
                    "kind": file.kind,
                    "id": file.id,
                    "file": file.path.file_name().map(|name| name.to_string_lossy().into_owned()),
                    "frames": file.frames,
                    "peak": file.peak,
                })).collect::<Vec<_>>(),
            });

            let path = directory.join("stems.json");

            std::fs::write(
                &path,
                format!(
                    "{}\n",
                    serde_json::to_string_pretty(&manifest)
                        .map_err(|error| OfflineError::Io(error.to_string()))?
                ),
            )
            .map_err(|error| {
                OfflineError::Io(format!("cannot write {}: {error}", path.display()))
            })?;
        }

        Ok(StemExportSummary {
            files,
            frames,
            warnings,
        })
    }
}

impl StemSink for FileStemSink {
    fn track_stem(&mut self, track: usize, start: u64, samples: &[f32]) {
        self.last_loud = last_loud_of(samples, start, self.last_loud);

        let result = self.tracks[track].write(self.trim, start, samples);

        self.record(result);
    }

    fn bus_stem(&mut self, bus: usize, start: u64, samples: &[f32]) {
        self.last_loud = last_loud_of(samples, start, self.last_loud);

        let result = self.buses[bus].write(self.trim, start, samples);

        self.record(result);
    }

    fn master_input(&mut self, start: u64, samples: &[f32]) {
        self.last_loud = last_loud_of(samples, start, self.last_loud);

        let result = self.master_input.write(self.trim, start, samples);

        self.record(result);
    }
}

impl StemCaptureSink for FileStemSink {
    fn master_output(&mut self, start: u64, samples: &[f32]) {
        let result = self.master.write(self.master_trim, start, samples);

        self.record(result);
    }

    fn last_loud_frame(&self) -> u64 {
        self.last_loud
    }

    fn take_error(&mut self) -> Option<OfflineError> {
        self.error.take()
    }
}

struct MasteredSink {
    writer: StemWriter,
    master_trim: u64,
    last_loud: u64,
    error: Option<OfflineError>,
}

impl MasteredSink {
    fn create(
        kind: &str,
        id: &str,
        path: PathBuf,
        format: SampleFormat,
        master_trim: u64,
    ) -> Result<Self, OfflineError> {
        Ok(Self {
            writer: StemWriter::create(kind, id, path, format)?,
            master_trim,
            last_loud: 0,
            error: None,
        })
    }

    fn finish(mut self, credits: Option<&str>) -> Result<StemFile, OfflineError> {
        if let Some(error) = self.error.take() {
            return Err(error);
        }

        self.writer.finish(credits)
    }
}

impl StemSink for MasteredSink {
    fn track_stem(&mut self, _track: usize, _start: u64, _samples: &[f32]) {}

    fn bus_stem(&mut self, _bus: usize, _start: u64, _samples: &[f32]) {}

    fn master_input(&mut self, _start: u64, _samples: &[f32]) {}
}

impl StemCaptureSink for MasteredSink {
    fn master_output(&mut self, start: u64, samples: &[f32]) {
        self.last_loud = last_loud_of(samples, start, self.last_loud);

        let result = self.writer.write(self.master_trim, start, samples);

        if self.error.is_none() {
            if let Err(error) = result {
                self.error = Some(error);
            }
        }
    }

    fn last_loud_frame(&self) -> u64 {
        self.last_loud
    }

    fn take_error(&mut self) -> Option<OfflineError> {
        self.error.take()
    }
}

fn sanitize(id: &str) -> String {
    let mut name = String::with_capacity(id.len());

    for character in id.chars() {
        if character.is_ascii_alphanumeric() {
            name.push(character.to_ascii_lowercase());
        } else if !name.ends_with('-') {
            name.push('-');
        }
    }

    let name = name.trim_matches('-');

    if name.is_empty() {
        "stem".to_string()
    } else {
        name.chars().take(MAX_NAME_CHARS).collect()
    }
}

fn unique_name(used: &mut BTreeSet<String>, name: String) -> String {
    if used.insert(name.clone()) {
        return name;
    }

    let (stem, extension) = match name.rsplit_once('.') {
        Some((stem, extension)) => (stem.to_string(), Some(extension.to_string())),
        None => (name, None),
    };

    for suffix in 2u32.. {
        let candidate = match &extension {
            Some(extension) => format!("{stem}-{suffix}.{extension}"),
            None => format!("{stem}-{suffix}"),
        };

        if used.insert(candidate.clone()) {
            return candidate;
        }
    }

    unreachable!("an unbounded suffix loop always finds a free name")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stem_names_do_not_collide_after_sanitizing() {
        let mut used = BTreeSet::new();

        assert_eq!(unique_name(&mut used, "bus-a-b.wav".into()), "bus-a-b.wav");
        assert_eq!(
            unique_name(&mut used, "bus-a-b.wav".into()),
            "bus-a-b-2.wav"
        );
        assert_eq!(
            unique_name(&mut used, "bus-a-b.wav".into()),
            "bus-a-b-3.wav"
        );
        assert_eq!(unique_name(&mut used, "master.wav".into()), "master.wav");
    }
}

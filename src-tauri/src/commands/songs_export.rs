use std::collections::BTreeMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use nodaw_dsp::plan::RenderPlan;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, State};

use crate::commands::export::verify_plan_packs;
use crate::commands::format_export::{encode_flac_tagged, AudioFormat};
use crate::commands::mp3_encode::Mp3Encoder;
use crate::commands::song_cover::CoverCache;
use crate::commands::song_tags::{SongTags, TagContainer};
pub(crate) use crate::commands::songs_export_run::render;
use crate::commands::songs_export_run::SongsRun;
use crate::security::error::CommandError;
use crate::security::path_guard::{PathGuard, ScopeKind};

const MAX_SONGS: usize = 128;
const MAX_KEPT_SAMPLES: usize = 1_536 * 1024 * 1024 / 4;
const SONGS_PROGRESS_EVENT: &str = "export://songs-progress";
const SAMPLE_RATE: u32 = 48_000;
const MAX_RUNS: usize = 64;

static RUNS: Mutex<BTreeMap<String, Arc<AtomicBool>>> = Mutex::new(BTreeMap::new());

fn run_flag(run: &str) -> Arc<AtomicBool> {
    let mut runs = RUNS
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);

    if runs.len() >= MAX_RUNS {
        runs.retain(|_, flag| Arc::strong_count(flag) > 1);
    }

    runs.entry(run.to_owned())
        .or_insert_with(|| Arc::new(AtomicBool::new(false)))
        .clone()
}

fn finish_run(run: &str) {
    RUNS.lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .remove(run);
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExportSongsRequest {
    pub run: String,
    pub folder: String,
    #[serde(default = "replaces_by_default")]
    pub overwrite: bool,
    #[serde(default)]
    pub assistant: bool,
    pub format: String,
    pub loudness: String,
    pub songs: Vec<SongEntry>,
}

fn replaces_by_default() -> bool {
    true
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SongEntry {
    pub number: u32,
    pub title: String,
    #[serde(default)]
    pub tags: SongTags,
    pub file_name: String,
    pub plan: RenderPlan,
    #[serde(default)]
    pub credits: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportSongsResult {
    pub folder: String,
    pub files: Vec<SongFile>,
    pub reference_lufs: Option<f32>,
    pub warnings: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SongFile {
    pub number: u32,
    pub path: String,
    pub loud_sections_lufs: Option<f32>,
    pub integrated_lufs: Option<f32>,
    pub true_peak_db: Option<f32>,
    pub match_db: f32,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct SongsProgress {
    index: usize,
    total: usize,
    phase: &'static str,
}

#[tauri::command(rename = "export.pick_folder")]
pub async fn export_pick_folder(
    guard: State<'_, Mutex<PathGuard>>,
) -> Result<Option<String>, CommandError> {
    let picked = rfd::AsyncFileDialog::new()
        .set_title("Choose a folder for the songs")
        .pick_folder()
        .await;
    let Some(folder) = picked else {
        return Ok(None);
    };
    let mut guard = guard
        .lock()
        .map_err(|_| CommandError::service("path guard lock is poisoned"))?;
    let directory = guard.register_user_selected_directory(folder.path().to_path_buf())?;

    Ok(Some(directory.to_string_lossy().into_owned()))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CancelSongsRequest {
    pub run: String,
}

#[tauri::command(rename = "export.cancel_songs")]
pub fn export_cancel_songs(request: CancelSongsRequest) {
    if !request.run.is_empty() && request.run.len() <= 64 {
        run_flag(&request.run).store(true, Ordering::Relaxed);
    }
}

#[tauri::command(rename = "export.songs")]
pub async fn export_songs(
    app: AppHandle,
    guard: State<'_, Mutex<PathGuard>>,
    request: ExportSongsRequest,
) -> Result<ExportSongsResult, CommandError> {
    let format = SongFormat::parse(&request.format).map_err(CommandError::service)?;

    if request.songs.is_empty() || request.songs.len() > MAX_SONGS {
        return Err(CommandError::service(format!(
            "an export writes 1 to {MAX_SONGS} songs"
        )));
    }

    if request.loudness != "match" && request.loudness != "own" {
        return Err(CommandError::service("loudness must be `match` or `own`"));
    }

    for song in &request.songs {
        song.tags
            .validate()
            .map_err(|error| CommandError::service(format!("{}: {error}", song.title)))?;
    }

    if request.run.is_empty() || request.run.len() > 64 {
        return Err(CommandError::service(
            "an export needs a run id of 1 to 64 characters",
        ));
    }

    let (folder, content_root) = {
        let mut guard = guard
            .lock()
            .map_err(|_| CommandError::service("path guard lock is poisoned"))?;
        let folder = if request.assistant {
            let named = std::path::Path::new(&request.folder);

            if named.is_absolute() {
                crate::filesystem::ensure_directory(named).map_err(|error| {
                    CommandError::service(format!("cannot create {}: {error}", named.display()))
                })?;
            }

            guard.register_named(&request.folder)?
        } else {
            guard.authorize(
                &request.folder,
                "export songs",
                &[ScopeKind::UserSelectedDirectory],
            )?
        };

        (
            folder,
            crate::commands::content::resolve_content_root(&guard).ok(),
        )
    };

    crate::filesystem::ensure_directory(&folder).map_err(|error| {
        CommandError::service(format!("cannot create {}: {error}", folder.display()))
    })?;

    check_targets(&folder, format, &request)?;

    let cancel = run_flag(&request.run);

    tauri::async_runtime::spawn_blocking(move || {
        crate::commands::export_progress::reporting(&app, || {
            if let Some(root) = content_root.as_deref() {
                for song in &request.songs {
                    verify_plan_packs(root, &song.plan).map_err(CommandError::service)?;
                }
            }

            let progress = |index: usize, phase: &'static str| {
                let _ = app.emit(
                    SONGS_PROGRESS_EVENT,
                    SongsProgress {
                        index,
                        total: request.songs.len(),
                        phase,
                    },
                );
            };
            let exported = crate::background::run(crate::background::Priority::User, || {
                let _scope = nodaw_dsp::offline::cancel_scope(&cancel);
                let run = SongsRun {
                    request: &request,
                    folder: &folder,
                    format,
                    content_root: content_root.as_deref(),
                    cancel: &cancel,
                    budget_samples: MAX_KEPT_SAMPLES,
                    covers: Default::default(),
                };

                run.export(&progress).map(|(result, _)| result)
            });

            finish_run(&request.run);

            crate::memory::release_soon();

            exported.map_err(CommandError::service)
        })
    })
    .await
    .map_err(|error| CommandError::service(format!("songs export worker failed: {error}")))?
}

pub(crate) fn song_file_name(file_name: &str, format: SongFormat) -> String {
    let name = std::path::Path::new(file_name)
        .file_name()
        .and_then(|name| name.to_str())
        .map(str::trim)
        .filter(|name| !name.is_empty())
        .unwrap_or("Song");
    let suffix = format!(".{}", format.extension());

    if name.to_ascii_lowercase().ends_with(&suffix) {
        name.to_owned()
    } else {
        format!("{name}{suffix}")
    }
}

fn check_targets(
    folder: &std::path::Path,
    format: SongFormat,
    request: &ExportSongsRequest,
) -> Result<(), CommandError> {
    let mut seen = std::collections::BTreeSet::new();
    let names: Vec<String> = request
        .songs
        .iter()
        .map(|song| song_file_name(&song.file_name, format))
        .collect();
    let shared: Vec<&String> = names
        .iter()
        .filter(|name| !seen.insert(name.to_lowercase()))
        .collect();

    if let Some(name) = shared.first() {
        return Err(CommandError::service(format!(
            "two songs would be written to {name}; give each song its own file name"
        )));
    }

    if request.overwrite {
        return Ok(());
    }

    let taken: Vec<&String> = names
        .iter()
        .filter(|name| folder.join(name).exists())
        .collect();

    if taken.is_empty() {
        return Ok(());
    }

    Err(CommandError::service(format!(
        "{} already exist in {}; export with overwrite to replace them",
        taken
            .iter()
            .map(|name| name.as_str())
            .collect::<Vec<_>>()
            .join(", "),
        folder.display()
    )))
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum SongFormat {
    Mp3,
    Wav,
    Flac,
}

impl SongFormat {
    pub(super) fn parse(value: &str) -> Result<Self, String> {
        match value {
            "mp3" => Ok(Self::Mp3),
            "wav" => Ok(Self::Wav),
            "flac" => Ok(Self::Flac),
            other => Err(format!("unknown song format `{other}` (mp3, wav or flac)")),
        }
    }

    pub(super) fn extension(self) -> &'static str {
        match self {
            Self::Mp3 => "mp3",
            Self::Wav => "wav",
            Self::Flac => "flac",
        }
    }

    pub(super) fn encode(
        self,
        samples: &[f32],
        song: &SongEntry,
        credits: Option<&str>,
        covers: &mut CoverCache,
    ) -> Result<Vec<u8>, String> {
        let (bytes, container) = match self {
            Self::Mp3 => {
                let mut encoder = Mp3Encoder::new()?;

                for chunk in samples.chunks(8_192 * 2) {
                    encoder.write(chunk)?;
                }

                (encoder.finish()?, TagContainer::Mp3)
            }
            Self::Wav => (
                AudioFormat::Wav24.encode(samples, SAMPLE_RATE, None, None)?,
                TagContainer::Wav,
            ),
            Self::Flac => (
                encode_flac_tagged(samples, SAMPLE_RATE, &[])?,
                TagContainer::Flac,
            ),
        };
        let cover = match song.tags.cover.as_deref() {
            Some(sha256) => Some(covers.get(sha256)?),
            None => None,
        };

        song.tags.write(bytes, container, credits, cover)
    }
}

#[cfg(test)]
#[path = "songs_export_tests.rs"]
mod tests;

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

use nodaw_dsp::analysis::loudness;
use nodaw_dsp::export::loudness::{master_loudness_gain, set_master_loudness_gain};
use nodaw_dsp::fx::loudness::{MAX_GAIN_DB, MIN_GAIN_DB};
use nodaw_dsp::offline::{OfflineRenderOptions, OfflineRenderer};
use nodaw_dsp::plan::RenderPlan;

use crate::commands::export::safe_credits;
use crate::commands::songs_export::{
    song_file_name, ExportSongsRequest, ExportSongsResult, SongEntry, SongFile, SongFormat,
};
use crate::commands::stems_export::stem_factories;
use crate::filesystem::{atomic_write, write_new};

const MATCH_TOLERANCE_LU: f32 = 0.3;
const MATCH_STEPS: usize = 2;
const MAX_MATCH_DB: f32 = 12.0;
const SAMPLE_RATE: u32 = 48_000;
const SONG_RENDER_BYTES: u64 = 1536 * 1024 * 1024;
const RESERVE_BYTES: u64 = 1024 * 1024 * 1024;
const CORES_PER_SONG: usize = 4;
pub(crate) const CANCELLED: &str = "the export was canceled";

pub(crate) struct SongsRun<'a> {
    pub request: &'a ExportSongsRequest,
    pub folder: &'a Path,
    pub format: SongFormat,
    pub content_root: Option<&'a Path>,
    pub cancel: &'a AtomicBool,
    pub budget_samples: usize,
    pub covers: std::sync::Mutex<crate::commands::song_cover::CoverCache>,
}

#[derive(Debug, Default)]
pub(crate) struct RunStats {
    pub renders: usize,
    pub peak_kept_samples: usize,
}

struct Matched {
    plan: RenderPlan,
    samples: Option<Vec<f32>>,
    loud: Option<f32>,
    match_db: f32,
}

struct Kept {
    limit: usize,
    now: usize,
    stats: RunStats,
}

impl Kept {
    fn keep(&mut self, samples: Vec<f32>) -> Option<Vec<f32>> {
        if self.now + samples.len() > self.limit {
            return None;
        }

        self.now += samples.len();
        self.stats.peak_kept_samples = self.stats.peak_kept_samples.max(self.now);

        Some(samples)
    }

    fn release(&mut self, samples: Option<&Vec<f32>>) {
        self.now -= samples.map_or(0, Vec::len);
    }
}

impl SongsRun<'_> {
    pub fn export(
        &self,
        progress: &(dyn Fn(usize, &'static str) + Sync),
    ) -> Result<(ExportSongsResult, RunStats), String> {
        let mut kept = Kept {
            limit: self.budget_samples,
            now: 0,
            stats: RunStats::default(),
        };
        let mut warnings = Vec::new();

        let (files, reference) = if self.request.loudness == "match" {
            self.matched(&mut kept, &mut warnings, progress)?
        } else {
            (self.own(&mut kept, progress)?, None)
        };

        let result = ExportSongsResult {
            folder: self.folder.to_string_lossy().into_owned(),
            files,
            reference_lufs: reference,
            warnings,
        };

        Ok((result, kept.stats))
    }

    fn own(
        &self,
        kept: &mut Kept,
        progress: &(dyn Fn(usize, &'static str) + Sync),
    ) -> Result<Vec<SongFile>, String> {
        let mut files = Vec::new();
        let indices: Vec<usize> = (0..self.request.songs.len()).collect();

        for window in indices.chunks(self.workers()) {
            for (index, samples) in window
                .iter()
                .zip(self.render_window(window, kept, progress)?)
            {
                progress(*index, "write");
                files.push(self.write(&self.request.songs[*index], &samples, 0.0)?);
                progress(*index, "done");
            }
        }

        Ok(files)
    }

    fn workers(&self) -> usize {
        let cores = std::thread::available_parallelism().map_or(4, std::num::NonZeroUsize::get);
        let memory = crate::memory::available_bytes().map_or(1, |bytes| {
            usize::try_from(bytes.saturating_sub(RESERVE_BYTES) / SONG_RENDER_BYTES).unwrap_or(1)
        });

        self.request
            .songs
            .len()
            .min(cores / CORES_PER_SONG)
            .min(memory)
            .max(1)
    }

    fn render_window(
        &self,
        window: &[usize],
        kept: &mut Kept,
        progress: &(dyn Fn(usize, &'static str) + Sync),
    ) -> Result<Vec<Vec<f32>>, String> {
        kept.stats.renders += window.len();

        if let [index] = window {
            progress(*index, "render");

            return Ok(vec![render(
                &self.request.songs[*index].plan,
                self.content_root,
                self.cancel,
            )?]);
        }

        std::thread::scope(|scope| {
            let renders: Vec<_> = window
                .iter()
                .map(|&index| {
                    scope.spawn(move || {
                        crate::background::lower_current_thread();
                        progress(index, "render");

                        render(
                            &self.request.songs[index].plan,
                            self.content_root,
                            self.cancel,
                        )
                    })
                })
                .collect();

            renders
                .into_iter()
                .map(|render| {
                    render
                        .join()
                        .unwrap_or_else(|_| Err("a song's render stopped unexpectedly".into()))
                })
                .collect()
        })
    }

    fn matched(
        &self,
        kept: &mut Kept,
        warnings: &mut Vec<String>,
        progress: &(dyn Fn(usize, &'static str) + Sync),
    ) -> Result<(Vec<SongFile>, Option<f32>), String> {
        let mut songs = Vec::new();
        let indices: Vec<usize> = (0..self.request.songs.len()).collect();

        for window in indices.chunks(self.workers()) {
            for (index, samples) in window
                .iter()
                .zip(self.render_window(window, kept, progress)?)
            {
                let loud = loudness::loud_sections_lufs(&samples);

                songs.push(Matched {
                    plan: self.request.songs[*index].plan.clone(),
                    samples: kept.keep(samples),
                    loud,
                    match_db: 0.0,
                });
            }
        }

        let reference = median(songs.iter().filter_map(|song| song.loud));

        if let Some(reference) = reference {
            for (index, song) in songs.iter_mut().enumerate() {
                progress(index, "match");
                self.correct(
                    song,
                    reference,
                    kept,
                    warnings,
                    &self.request.songs[index].title,
                )?;
            }
        }

        let mut files = Vec::new();

        for (index, (mut song, entry)) in songs.into_iter().zip(&self.request.songs).enumerate() {
            progress(index, "write");

            let samples = match song.samples.take() {
                Some(samples) => {
                    kept.release(Some(&samples));
                    samples
                }
                None => self.render(&song.plan, kept)?,
            };

            files.push(self.write(entry, &samples, song.match_db)?);
            progress(index, "done");
        }

        Ok((files, reference))
    }

    fn correct(
        &self,
        song: &mut Matched,
        reference: f32,
        kept: &mut Kept,
        warnings: &mut Vec<String>,
        title: &str,
    ) -> Result<(), String> {
        for _ in 0..MATCH_STEPS {
            let Some(loud) = song.loud else {
                return Ok(());
            };
            let miss = reference - loud;

            if miss.abs() <= MATCH_TOLERANCE_LU {
                return Ok(());
            }

            let Some(gain) = master_loudness_gain(&song.plan) else {
                warnings.push(format!(
                    "{title}: its master has no loudness stage; it keeps its own loudness"
                ));

                return Ok(());
            };
            let step = miss.clamp(-MAX_MATCH_DB - song.match_db, MAX_MATCH_DB - song.match_db);
            let moved = (gain + step).clamp(MIN_GAIN_DB, MAX_GAIN_DB);

            if (moved - gain).abs() < 0.05 || !set_master_loudness_gain(&mut song.plan, moved) {
                break;
            }

            song.match_db += moved - gain;

            let samples = self.render(&song.plan, kept)?;

            song.loud = loudness::loud_sections_lufs(&samples);
            kept.release(song.samples.take().as_ref());
            song.samples = kept.keep(samples);
        }

        if let Some(loud) = song
            .loud
            .filter(|loud| (reference - loud).abs() > MATCH_TOLERANCE_LU)
        {
            warnings.push(format!("{title}: its loud sections stay {:+.1} LU from the others' (its master's loudness gain is at its limit)", loud - reference));
        }

        Ok(())
    }

    fn write(&self, entry: &SongEntry, samples: &[f32], match_db: f32) -> Result<SongFile, String> {
        let metrics = loudness::measure(samples, SAMPLE_RATE as f32);
        let credits = safe_credits(entry.credits.clone());
        let bytes = self.format.encode(
            samples,
            entry,
            credits.as_deref(),
            &mut self
                .covers
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner),
        )?;
        let path = self
            .folder
            .join(song_file_name(&entry.file_name, self.format));

        if self.cancel.load(Ordering::Relaxed) {
            return Err(CANCELLED.into());
        }

        if self.request.overwrite {
            atomic_write(&path, &bytes).map_err(|error| error.to_string())?;
        } else {
            write_new(&path, &bytes).map_err(|error| match error.kind() {
                std::io::ErrorKind::AlreadyExists => format!("{} appeared during the export and was kept; export with overwrite to replace it", path.display()),
                std::io::ErrorKind::Unsupported => format!("{} was not written: {error}; export with overwrite or into another folder", path.display()),
                _ => error.to_string(),
            })?;
        }

        Ok(SongFile {
            number: entry.number,
            path: path.to_string_lossy().into_owned(),
            loud_sections_lufs: loudness::loud_sections_lufs(samples),
            integrated_lufs: metrics.integrated_lufs,
            true_peak_db: loudness::linear_to_db(metrics.true_peak),
            match_db,
        })
    }

    fn render(&self, plan: &RenderPlan, kept: &mut Kept) -> Result<Vec<f32>, String> {
        kept.stats.renders += 1;

        render(plan, self.content_root, self.cancel)
    }
}

pub(crate) fn render(
    plan: &RenderPlan,
    content_root: Option<&Path>,
    cancel: &AtomicBool,
) -> Result<Vec<f32>, String> {
    if cancel.load(Ordering::Relaxed) {
        return Err(CANCELLED.into());
    }

    let root: Option<PathBuf> = content_root.map(Path::to_path_buf);

    crate::plugin_host::retrying(|| {
        let mut renderer = OfflineRenderer::with_factories(
            plan,
            OfflineRenderOptions::SONG_EXPORT,
            stem_factories(root.clone()),
        )
        .map_err(|error| error.to_string())?;
        let mut samples = Vec::new();

        renderer
            .render_to_sink(cancel, &mut |block| {
                samples.extend_from_slice(block);

                Ok(())
            })
            .map_err(|error| {
                if cancel.load(Ordering::Relaxed) {
                    CANCELLED.to_owned()
                } else {
                    error.to_string()
                }
            })?;

        Ok(samples)
    })
}

fn median(values: impl Iterator<Item = f32>) -> Option<f32> {
    let mut values: Vec<f32> = values.collect();

    values.sort_by(f32::total_cmp);
    values.get(values.len().saturating_sub(1) / 2).copied()
}

use std::collections::{HashMap, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Instant;

use nodaw_models::music::analysis::{AnalysisModel, TimeSpan};
use nodaw_models::music::{
    default_threads, MusicAnalyzer, SongAnalysis, Stems, PIPELINE_VERSION, SAMPLE_RATE, SOURCES,
};
use nodaw_models::pack::{find_runnable_model, KIND_LYRICS, KIND_MUSIC_ANALYSIS};
use serde::Serialize;

use super::installed_model;
use crate::filesystem::{atomic_write, read_binary_file};
use crate::persistence::workspace_files::{workspace_file_store, WorkspaceBlobs};

const MAX_SECONDS: usize = 20 * 60;
const ETA_AFTER: f32 = 0.05;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", tag = "state")]
pub enum AnalysisStatus {
    Idle,
    Queued,
    Running { stage: String, fraction: f32 },
    Ready,
    Failed { message: String },
    Unavailable { message: String },
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalysisProgress {
    pub sha256: String,
    pub job: &'static str,
    pub stage: String,
    pub fraction: f32,
    pub eta_seconds: Option<f64>,
}

pub type Notify = Arc<dyn Fn(AnalysisProgress) + Send + Sync>;

#[derive(Debug, Clone, PartialEq)]
enum JobKind {
    Analysis,
    CleanVocals(Vec<TimeSpan>),
}

impl JobKind {
    fn name(&self) -> &'static str {
        match self {
            Self::Analysis => "analysis",
            Self::CleanVocals(_) => "clean-vocals",
        }
    }
}

#[derive(Debug, Clone)]
struct Job {
    sha256: String,
    kind: JobKind,
}

#[derive(Default)]
struct Queue {
    waiting: VecDeque<Job>,
    running: Option<(Job, Arc<AtomicBool>)>,
    statuses: HashMap<String, AnalysisStatus>,
    clean_statuses: HashMap<String, AnalysisStatus>,
    worker: bool,
}

impl Queue {
    fn next(&mut self) -> Option<Job> {
        let index = self
            .waiting
            .iter()
            .position(|job| job.kind == JobKind::Analysis)
            .or((!self.waiting.is_empty()).then_some(0))?;

        self.waiting.remove(index)
    }

    fn statuses_of(&mut self, kind: &JobKind) -> &mut HashMap<String, AnalysisStatus> {
        match kind {
            JobKind::Analysis => &mut self.statuses,
            JobKind::CleanVocals(_) => &mut self.clean_statuses,
        }
    }

    fn holds(&self, sha256: &str, name: &str) -> bool {
        let busy = |job: &Job| job.sha256 == sha256 && job.kind.name() == name;

        self.waiting.iter().any(busy)
            || self
                .running
                .as_ref()
                .is_some_and(|(job, cancel)| busy(job) && !cancel.load(Ordering::Relaxed))
    }

    fn waits_for(&self, sha256: &str, name: &str) -> bool {
        self.waiting
            .iter()
            .any(|job| job.sha256 == sha256 && job.kind.name() == name)
    }
}

#[derive(Default)]
pub struct MusicAnalysisQueue {
    queue: Arc<Mutex<Queue>>,
}

impl MusicAnalysisQueue {
    pub fn request(
        &self,
        content_root: Option<PathBuf>,
        sha256: &str,
        notify: Notify,
    ) -> Result<AnalysisStatus, String> {
        let store = workspace_file_store();

        store
            .path(sha256)
            .filter(|path| path.is_file())
            .ok_or_else(|| format!("file {sha256} is not on this computer"))?;

        let stored = store.analysis(sha256).is_some();

        if stored && stems_present(sha256) {
            return Ok(self.set(sha256, AnalysisStatus::Ready));
        }

        let Some(root) = content_root else {
            return Ok(self.set(
                sha256,
                if stored {
                    AnalysisStatus::Ready
                } else {
                    AnalysisStatus::Unavailable {
                        message: "the content directory is unavailable".into(),
                    }
                },
            ));
        };

        if let Err(message) = installed_model(&root, KIND_MUSIC_ANALYSIS) {
            return Ok(self.set(
                sha256,
                if stored {
                    AnalysisStatus::Ready
                } else {
                    AnalysisStatus::Unavailable { message }
                },
            ));
        }

        let mut queue = self
            .queue
            .lock()
            .map_err(|_| "the analysis queue is poisoned".to_string())?;

        if queue.holds(sha256, "analysis") {
            return Ok(queue
                .statuses
                .get(sha256)
                .cloned()
                .unwrap_or(AnalysisStatus::Queued));
        }

        queue.waiting.push_back(Job {
            sha256: sha256.to_string(),
            kind: JobKind::Analysis,
        });
        queue
            .statuses
            .insert(sha256.to_string(), AnalysisStatus::Queued);
        notify(progress(sha256, "analysis", "queued", 0.0, None));
        self.ensure_worker(&mut queue, root, notify)?;

        Ok(AnalysisStatus::Queued)
    }

    pub fn request_clean_vocals(
        &self,
        content_root: Option<PathBuf>,
        sha256: &str,
        spans: Option<Vec<TimeSpan>>,
        notify: Notify,
    ) -> Result<AnalysisStatus, String> {
        let Some(analysis) = self.get(sha256) else {
            return Ok(AnalysisStatus::Unavailable {
                message: "analyze the take first".into(),
            });
        };
        let Some(root) = content_root else {
            return Ok(AnalysisStatus::Unavailable {
                message: "the content directory is unavailable".into(),
            });
        };

        let model = match super::clean_vocals::identity(&root) {
            Ok(model) => model,
            Err(message) => {
                return Ok(self.set_clean(sha256, AnalysisStatus::Unavailable { message }))
            }
        };
        let dir = workspace_file_store()
            .derived(sha256)
            .ok_or("not a file hash")?;
        let spans = spans.unwrap_or_else(|| analysis.vocal_activity.clone());

        if super::clean_vocals::pending_spans(
            &spans,
            &analysis.stems.vocals_clean,
            analysis.duration_seconds,
            |region| super::clean_vocals::usable(region, &model, &dir),
        )
        .is_empty()
        {
            return Ok(self.set_clean(sha256, AnalysisStatus::Ready));
        }

        let mut queue = self
            .queue
            .lock()
            .map_err(|_| "the analysis queue is poisoned".to_string())?;
        let waiting = queue
            .waiting
            .iter_mut()
            .find(|job| job.sha256 == sha256 && job.kind.name() == "clean-vocals");

        if let Some(Job {
            kind: JobKind::CleanVocals(queued),
            ..
        }) = waiting
        {
            queued.extend(spans);

            return Ok(AnalysisStatus::Queued);
        }

        queue.waiting.push_back(Job {
            sha256: sha256.to_string(),
            kind: JobKind::CleanVocals(spans),
        });
        queue
            .clean_statuses
            .insert(sha256.to_string(), AnalysisStatus::Queued);
        notify(progress(sha256, "clean-vocals", "queued", 0.0, None));
        self.ensure_worker(&mut queue, root, notify)?;

        Ok(AnalysisStatus::Queued)
    }

    pub fn clean_status(&self, sha256: &str) -> AnalysisStatus {
        self.queue
            .lock()
            .ok()
            .and_then(|queue| queue.clean_statuses.get(sha256).cloned())
            .unwrap_or(AnalysisStatus::Idle)
    }

    fn ensure_worker(
        &self,
        queue: &mut Queue,
        root: PathBuf,
        notify: Notify,
    ) -> Result<(), String> {
        if queue.worker {
            return Ok(());
        }

        queue.worker = true;

        let shared = self.queue.clone();

        std::thread::Builder::new()
            .name("nodaw-music-analysis".into())
            .spawn(move || {
                crate::background::run(crate::background::Priority::Low, || {
                    work(&shared, &root, &notify)
                })
            })
            .map(|_| ())
            .map_err(|error| format!("cannot start the analysis worker: {error}"))
    }

    pub fn get(&self, sha256: &str) -> Option<SongAnalysis> {
        workspace_file_store()
            .analysis(sha256)
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
    }

    pub fn status(&self, sha256: &str) -> AnalysisStatus {
        if workspace_file_store().analysis(sha256).is_some() {
            return AnalysisStatus::Ready;
        }

        self.queue
            .lock()
            .ok()
            .and_then(|queue| queue.statuses.get(sha256).cloned())
            .unwrap_or(AnalysisStatus::Idle)
    }

    pub fn cancel(&self, sha256: &str, notify: &Notify) -> AnalysisStatus {
        let dropped: Vec<&'static str> = {
            let Ok(mut queue) = self.queue.lock() else {
                return AnalysisStatus::Idle;
            };
            let dropped = queue
                .waiting
                .iter()
                .filter(|job| job.sha256 == sha256)
                .map(|job| job.kind.name())
                .collect();

            queue.waiting.retain(|job| job.sha256 != sha256);

            if let Some((job, cancel)) = &queue.running {
                if job.sha256 == sha256 {
                    cancel.store(true, Ordering::Relaxed);
                }
            }

            if !matches!(queue.statuses.get(sha256), Some(AnalysisStatus::Ready)) {
                queue
                    .statuses
                    .insert(sha256.to_string(), AnalysisStatus::Idle);
            }

            queue
                .clean_statuses
                .insert(sha256.to_string(), AnalysisStatus::Idle);

            dropped
        };

        for job in dropped {
            notify(progress(sha256, job, "idle", 0.0, None));
        }

        // The queue guard is dropped here: `status` takes the lock itself.
        self.status(sha256)
    }

    fn set_clean(&self, sha256: &str, status: AnalysisStatus) -> AnalysisStatus {
        if let Ok(mut queue) = self.queue.lock() {
            queue
                .clean_statuses
                .insert(sha256.to_string(), status.clone());
        }

        status
    }

    fn set(&self, sha256: &str, status: AnalysisStatus) -> AnalysisStatus {
        if let Ok(mut queue) = self.queue.lock() {
            queue.statuses.insert(sha256.to_string(), status.clone());
        }

        status
    }
}

fn work(shared: &Arc<Mutex<Queue>>, root: &Path, notify: &Notify) {
    let lock = &**shared;
    let mut analyzer: Option<(String, MusicAnalyzer)> = None;
    loop {
        crate::background::yield_slot(crate::background::Priority::Low);

        let (job, cancel) = {
            let Ok(mut queue) = lock.lock() else {
                return;
            };

            let Some(next) = queue.next() else {
                queue.worker = false;
                queue.running = None;

                return;
            };
            let cancel = Arc::new(AtomicBool::new(false));

            queue.running = Some((next.clone(), cancel.clone()));
            queue.statuses_of(&next.kind).insert(
                next.sha256.clone(),
                AnalysisStatus::Running {
                    stage: "decode".into(),
                    fraction: 0.0,
                },
            );

            (next, cancel)
        };
        let outcome = match &job.kind {
            JobKind::Analysis => analyze(&job.sha256, root, &mut analyzer, &cancel, shared, notify),
            JobKind::CleanVocals(spans) => {
                clean_vocals(&job.sha256, spans, root, &cancel, shared, notify)
            }
        };
        let status = match outcome {
            Ok(()) => AnalysisStatus::Ready,
            Err(_) if cancel.load(Ordering::Relaxed) => AnalysisStatus::Idle,
            Err(message) => AnalysisStatus::Failed { message },
        };
        let stage = match &status {
            AnalysisStatus::Ready => "ready",
            AnalysisStatus::Failed { .. } => "failed",
            _ => "idle",
        };

        let superseded = match lock.lock() {
            Ok(mut queue) => {
                queue.running = None;

                let superseded = queue.waits_for(&job.sha256, job.kind.name());

                if !superseded {
                    queue
                        .statuses_of(&job.kind)
                        .insert(job.sha256.clone(), status);
                }

                superseded
            }
            Err(_) => false,
        };

        if superseded {
            continue;
        }

        notify(progress(
            &job.sha256,
            job.kind.name(),
            stage,
            if stage == "ready" { 1.0 } else { 0.0 },
            None,
        ));
    }
}

fn clean_vocals(
    sha256: &str,
    spans: &[TimeSpan],
    root: &Path,
    cancel: &AtomicBool,
    shared: &Arc<Mutex<Queue>>,
    notify: &Notify,
) -> Result<(), String> {
    let started = Instant::now();
    let mut report = |fraction: f32| {
        if let Ok(mut queue) = shared.lock() {
            queue.clean_statuses.insert(
                sha256.to_string(),
                AnalysisStatus::Running {
                    stage: "clean-vocals".into(),
                    fraction,
                },
            );
        }

        notify(progress(
            sha256,
            "clean-vocals",
            "clean-vocals",
            fraction,
            eta(started, fraction),
        ));
    };

    super::clean_vocals::separate(sha256, spans, root, cancel, &mut report)
}

fn eta(started: Instant, fraction: f32) -> Option<f64> {
    (fraction >= ETA_AFTER)
        .then(|| started.elapsed().as_secs_f64() / f64::from(fraction) * f64::from(1.0 - fraction))
}

fn analyze(
    sha256: &str,
    root: &Path,
    analyzer: &mut Option<(String, MusicAnalyzer)>,
    cancel: &AtomicBool,
    shared: &Arc<Mutex<Queue>>,
    notify: &Notify,
) -> Result<(), String> {
    let store = workspace_file_store();
    let path = store.path(sha256).ok_or("not a file hash")?;
    let (bytes, _) = read_binary_file(&path, Some(crate::format::MAX_WORKSPACE_FILE_BYTES as u64))
        .map_err(|error| format!("cannot read the file: {error}"))?;
    let decoded = nodaw_models::audio::decode_cancellable(&bytes, MAX_SECONDS, cancel)?;
    let stereo = nodaw_models::audio::resample_stereo(&decoded, SAMPLE_RATE)?;

    drop(decoded);
    drop(bytes);

    let installed = installed_model(root, KIND_MUSIC_ANALYSIS)?;

    if analyzer.as_ref().map(|(hash, _)| hash) != Some(&installed.hash) {
        let lyrics = find_runnable_model(&installed.directory, KIND_LYRICS).ok();
        let mut models = vec![AnalysisModel {
            id: installed.identity.model_id.clone(),
            version: installed.identity.model_version.clone(),
        }];

        if let Some(entry) = &lyrics {
            models.push(AnalysisModel {
                id: entry.id.clone(),
                version: entry.version.clone(),
            });
        }

        let files = installed.entry.music_analysis_files(&installed.directory)?;
        let lyrics_files = lyrics
            .map(|entry| entry.lyrics_files(&installed.directory))
            .transpose()?;

        *analyzer = Some((
            installed.hash.clone(),
            MusicAnalyzer::load(&files, lyrics_files.as_ref(), models, default_threads())?,
        ));
    }

    let (_, loaded) = analyzer.as_mut().expect("loaded above");
    let started = Instant::now();
    let mut report = |stage: nodaw_models::music::Stage, _: f32, overall: f32| {
        if let Ok(mut queue) = shared.lock() {
            queue.statuses.insert(
                sha256.to_string(),
                AnalysisStatus::Running {
                    stage: stage.name().into(),
                    fraction: overall,
                },
            );
        }

        notify(progress(
            sha256,
            "analysis",
            stage.name(),
            overall,
            eta(started, overall),
        ));
    };
    let mut result = loaded
        .analyze(&stereo, sha256, cancel, &mut report)
        .map_err(|error| error.to_string())?;

    drop(stereo);
    notify(progress(sha256, "analysis", "stems", 1.0, None));

    let clean = store.kept_clean_regions(sha256);

    result.analysis.stems = store_stems(sha256, &result.stems)?;

    if let Some((regions, separation)) = clean {
        result.analysis.stems.vocals_clean = regions;
        result.analysis.vocal_separation = separation;
    }

    result.analysis.validate(sha256)?;

    let json = serde_json::to_vec(&result.analysis).map_err(|error| error.to_string())?;

    store.write_analysis(sha256, PIPELINE_VERSION, &json)
}

fn stems_present(sha256: &str) -> bool {
    workspace_file_store().derived(sha256).is_some_and(|dir| {
        SOURCES
            .iter()
            .all(|name| dir.join(format!("{name}.flac")).is_file())
    })
}

fn store_stems(
    sha256: &str,
    stems: &Stems,
) -> Result<nodaw_models::music::analysis::StemFiles, String> {
    let dir = workspace_file_store()
        .derived(sha256)
        .ok_or("not a file hash")?;

    crate::filesystem::ensure_directory(&dir).map_err(|error| error.to_string())?;

    let hashes: Vec<Result<String, String>> = std::thread::scope(|scope| {
        let workers: Vec<_> = SOURCES
            .iter()
            .zip(&stems.stems)
            .map(|(name, samples)| {
                let dir = &dir;

                scope.spawn(move || {
                    let flac = crate::commands::format_export::encode_flac(
                        samples,
                        SAMPLE_RATE,
                        None,
                        None,
                    )?;

                    atomic_write(&dir.join(format!("{name}.flac")), &flac)
                        .map_err(|error| error.to_string())?;

                    Ok(crate::format::workspace_files::sha256_hex(&flac))
                })
            })
            .collect();

        workers
            .into_iter()
            .map(|worker| {
                worker
                    .join()
                    .unwrap_or_else(|_| Err("a stem encoder failed".into()))
            })
            .collect()
    });
    let hashes: Vec<String> = hashes.into_iter().collect::<Result<_, _>>()?;
    let [drums, bass, other, vocals]: [String; 4] = hashes
        .try_into()
        .map_err(|_| "a stem is missing".to_string())?;

    Ok(nodaw_models::music::analysis::StemFiles {
        drums,
        bass,
        other,
        vocals,
        vocals_clean: Vec::new(),
    })
}

fn progress(
    sha256: &str,
    job: &'static str,
    stage: &str,
    fraction: f32,
    eta_seconds: Option<f64>,
) -> AnalysisProgress {
    AnalysisProgress {
        sha256: sha256.to_string(),
        job,
        stage: stage.to_string(),
        fraction,
        eta_seconds,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn recorder() -> (Notify, Arc<Mutex<Vec<String>>>) {
        let events = Arc::new(Mutex::new(Vec::new()));
        let sink = events.clone();
        let notify: Notify = Arc::new(move |progress: AnalysisProgress| {
            if let Ok(mut events) = sink.lock() {
                events.push(format!("{}:{}", progress.job, progress.stage));
            }
        });

        (notify, events)
    }

    #[test]
    fn cancelling_a_queued_take_reports_it_idle_and_lets_it_queue_again() {
        let queue = MusicAnalysisQueue::default();
        let sha256 = "7".repeat(64);

        if let Ok(mut held) = queue.queue.lock() {
            held.waiting.push_back(Job {
                sha256: sha256.clone(),
                kind: JobKind::Analysis,
            });
            held.statuses.insert(sha256.clone(), AnalysisStatus::Queued);
        }

        let (notify, events) = recorder();

        assert_eq!(queue.cancel(&sha256, &notify), AnalysisStatus::Idle);
        assert_eq!(
            events
                .lock()
                .map(|events| events.clone())
                .unwrap_or_default(),
            vec!["analysis:idle".to_string()]
        );
        assert!(queue
            .queue
            .lock()
            .is_ok_and(|held| !held.holds(&sha256, "analysis")));
    }

    #[test]
    fn a_running_job_being_cancelled_no_longer_holds_its_take() {
        let queue = MusicAnalysisQueue::default();
        let sha256 = "8".repeat(64);
        let cancel = Arc::new(AtomicBool::new(false));

        if let Ok(mut held) = queue.queue.lock() {
            held.running = Some((
                Job {
                    sha256: sha256.clone(),
                    kind: JobKind::Analysis,
                },
                cancel.clone(),
            ));
        }

        let (notify, _) = recorder();

        assert!(queue
            .queue
            .lock()
            .is_ok_and(|held| held.holds(&sha256, "analysis")));
        queue.cancel(&sha256, &notify);
        assert!(cancel.load(Ordering::Relaxed));
        assert!(queue
            .queue
            .lock()
            .is_ok_and(|held| !held.holds(&sha256, "analysis")));
    }
}

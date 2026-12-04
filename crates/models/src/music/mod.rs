pub mod analysis;
mod beats;
mod chords;
mod contour;
pub mod cqt;
mod features;
mod grid;
mod key;
mod lyrics;
mod monophony;
mod notes;
mod pipeline;
mod separation;
mod stft;
mod validate;
mod vocals;

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};

pub use analysis::{SongAnalysis, CLEAN_VOCALS_VERSION, PIPELINE_VERSION};
pub use pipeline::{AnalysisResult, MusicAnalyzer, Stage};
pub use separation::{Stems, SAMPLE_RATE, SOURCES};
pub use vocals::{VocalSeparationFiles, VocalSeparator};

pub fn default_threads() -> usize {
    std::thread::available_parallelism()
        .map_or(4, |count| count.get() / 2)
        .max(1)
}

#[derive(Debug, Clone)]
pub struct MusicAnalysisFiles {
    pub runtime: PathBuf,
    pub separation: PathBuf,
    pub beats: PathBuf,
    pub notes: PathBuf,
    pub chords: PathBuf,
    pub chord_table: PathBuf,
    pub pitch: PathBuf,
}

#[derive(Debug, Clone)]
pub struct LyricsFiles {
    pub runtime: PathBuf,
    pub model: PathBuf,
}

#[derive(Debug, Clone, PartialEq)]
pub enum AnalysisError {
    Cancelled,
    Failed(String),
}

impl std::fmt::Display for AnalysisError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Cancelled => formatter.write_str("analysis canceled"),
            Self::Failed(message) => formatter.write_str(message),
        }
    }
}

impl From<String> for AnalysisError {
    fn from(message: String) -> Self {
        Self::Failed(message)
    }
}

pub struct Control<'a> {
    cancel: &'a AtomicBool,
    report: Box<dyn FnMut(f32) + 'a>,
}

impl<'a> Control<'a> {
    pub fn new(cancel: &'a AtomicBool, report: impl FnMut(f32) + 'a) -> Self {
        Self {
            cancel,
            report: Box::new(report),
        }
    }

    pub fn progress(&mut self, fraction: f32) {
        (self.report)(fraction.clamp(0.0, 1.0));
    }

    pub fn cancelled(&self) -> bool {
        self.cancel.load(Ordering::Relaxed)
    }

    pub fn cancel_flag(&self) -> &'a AtomicBool {
        self.cancel
    }

    pub fn scoped(&mut self, offset: f32, share: f32) -> Control<'_> {
        let report = &mut self.report;

        Control {
            cancel: self.cancel,
            report: Box::new(move |fraction| report((offset + share * fraction).clamp(0.0, 1.0))),
        }
    }
}

fn checkpoint(control: &Control) -> Result<(), AnalysisError> {
    if control.cancelled() {
        return Err(AnalysisError::Cancelled);
    }

    Ok(())
}

fn onnx_error(error: impl std::fmt::Display) -> AnalysisError {
    AnalysisError::Failed(format!("a music analysis model failed: {error}"))
}

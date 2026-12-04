use std::sync::atomic::AtomicBool;
use std::time::Instant;

use super::analysis::{
    round3, AnalysisModel, ChordSpan, DrumHit, Lyrics, SongAnalysis, StemFiles, StemNotes,
    PIPELINE_VERSION,
};
use super::beats::{self, BeatTracker};
use super::chords::ChordRecognizer;
use super::contour::{self, PitchTracker};
use super::cqt;
use super::features::{self, BarInputs};
use super::grid;
use super::key;
use super::lyrics::{self, LyricsTranscriber};
use super::monophony;
use super::notes::{self, NoteSettings, NoteTranscriber};
use super::separation::{self, Separator, Stems};
use super::{AnalysisError, Control, LyricsFiles, MusicAnalysisFiles};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Stage {
    Separate,
    Grid,
    Notes,
    Chords,
    Drums,
    Lyrics,
    Features,
}

impl Stage {
    pub const ALL: [Stage; 7] = [
        Stage::Separate,
        Stage::Grid,
        Stage::Notes,
        Stage::Chords,
        Stage::Drums,
        Stage::Lyrics,
        Stage::Features,
    ];

    pub fn name(self) -> &'static str {
        match self {
            Stage::Separate => "separate",
            Stage::Grid => "grid",
            Stage::Notes => "notes",
            Stage::Chords => "chords",
            Stage::Drums => "drums",
            Stage::Lyrics => "lyrics",
            Stage::Features => "features",
        }
    }

    fn weight(self) -> f32 {
        match self {
            Stage::Separate => 0.62,
            Stage::Grid => 0.03,
            Stage::Notes => 0.1,
            Stage::Chords => 0.05,
            Stage::Drums => 0.02,
            Stage::Lyrics => 0.15,
            Stage::Features => 0.03,
        }
    }

    fn offset(self) -> f32 {
        Self::ALL
            .iter()
            .take_while(|stage| **stage != self)
            .map(|stage| stage.weight())
            .sum()
    }
}

pub struct AnalysisResult {
    pub analysis: SongAnalysis,
    pub stems: Stems,
    pub timings: Vec<(Stage, f64)>,
}

pub struct MusicAnalyzer {
    files: MusicAnalysisFiles,
    lyrics: Option<LyricsFiles>,
    threads: usize,
    models: Vec<AnalysisModel>,
}

impl MusicAnalyzer {
    pub fn load(
        files: &MusicAnalysisFiles,
        lyrics: Option<&LyricsFiles>,
        models: Vec<AnalysisModel>,
        threads: usize,
    ) -> Result<Self, String> {
        crate::onnx::init_runtime(&files.runtime)?;

        Ok(Self {
            files: files.clone(),
            lyrics: lyrics.cloned(),
            threads,
            models,
        })
    }

    pub fn analyze(
        &mut self,
        stereo: &[f32],
        sha256: &str,
        cancel: &AtomicBool,
        report: &mut dyn FnMut(Stage, f32, f32),
    ) -> Result<AnalysisResult, AnalysisError> {
        let rate = separation::SAMPLE_RATE;
        let duration = stereo.len() as f64 / 2.0 / f64::from(rate);
        let mix = mono(stereo);
        let mix_22k = resample(&mix, rate, cqt::SAMPLE_RATE)?;
        let mut timings = Vec::new();

        let (stage, started) = (Stage::Separate, Instant::now());
        let stems = Separator::new(self.session(&self.files.separation)?)
            .separate(stereo, &mut stage_control(cancel, stage, report))?;
        timings.push((stage, started.elapsed().as_secs_f64()));

        let (stage, started) = (Stage::Grid, Instant::now());
        let times = BeatTracker::new(self.session(&self.files.beats)?)
            .track(&mix_22k, &mut stage_control(cancel, stage, report))?;
        let grid = grid::build(&times, duration);
        let vocals_mono = mono(stems.get("vocals").unwrap_or_default());
        let mut bar_lengths: Vec<f64> = grid.bars.iter().map(|bar| bar.end - bar.start).collect();

        bar_lengths.sort_by(f64::total_cmp);

        let bar_seconds = bar_lengths
            .get(bar_lengths.len() / 2)
            .copied()
            .unwrap_or(2.0);
        let vocal_activity =
            features::vocal_activity(&vocals_mono, &mix, rate, &grid.grid.beats, bar_seconds);
        timings.push((stage, started.elapsed().as_secs_f64()));

        let (stage, started) = (Stage::Notes, Instant::now());
        let mut control = stage_control(cancel, stage, report);
        let mut transcriber = NoteTranscriber::new(self.session(&self.files.notes)?);
        let bass_22k = stem_22k(&stems, "bass")?;
        let vocals_22k = stem_22k(&stems, "vocals")?;
        let other_22k = stem_22k(&stems, "other")?;
        let bass_raw = transcriber.transcribe(
            &bass_22k,
            &NoteSettings::band(Some(30.0), Some(400.0)),
            &mut control.scoped(0.0, 0.3),
        )?;
        let vocal_raw = transcriber.transcribe(
            &vocals_22k,
            &NoteSettings::band(Some(80.0), Some(1400.0)),
            &mut control.scoped(0.3, 0.3),
        )?;
        let other_raw = transcriber.transcribe(
            &other_22k,
            &NoteSettings::band(None, None),
            &mut control.scoped(0.6, 0.3),
        )?;

        drop(transcriber);

        let vocals_16k = resample(&vocals_mono, rate, contour::SAMPLE_RATE)?;
        let pitch_frames = PitchTracker::new(self.session(&self.files.pitch)?)
            .track(&vocals_16k, &mut control.scoped(0.9, 0.1))?;
        let vocal_contour =
            contour::beat_contour(&pitch_frames, &grid.grid.beats, duration, &vocal_activity);

        drop(control);
        timings.push((stage, started.elapsed().as_secs_f64()));

        let (stage, started) = (Stage::Chords, Instant::now());
        let cqt = cqt::hybrid_cqt(&mix_22k);
        let chords =
            ChordRecognizer::new(self.session(&self.files.chords)?, &self.files.chord_table)?
                .recognize(&cqt, &mut stage_control(cancel, stage, report))?;
        let notes = StemNotes {
            bass: monophony::bass_line(&bass_raw, &chords),
            vocals: monophony::vocal_line(&vocal_raw)
                .into_iter()
                .filter(|note| {
                    vocal_activity
                        .iter()
                        .any(|span| span.start <= note.start && note.start < span.end)
                })
                .collect(),
            other: monophony::polyphonic(&other_raw),
        };
        let key = key::estimate(&cqt, &chords, &notes.bass);
        timings.push((stage, started.elapsed().as_secs_f64()));

        let (stage, started) = (Stage::Drums, Instant::now());
        let drums_mono = mono(stems.get("drums").unwrap_or_default());
        let drums: Vec<DrumHit> = nodaw_dsp::analysis::drums::detect(&drums_mono, rate as f32)
            .into_iter()
            .map(|hit| DrumHit {
                time: round3(hit.time),
                lane: hit.lane.to_string(),
                velocity: hit.velocity,
            })
            .collect();
        report(stage, 1.0, stage.offset() + stage.weight());
        timings.push((stage, started.elapsed().as_secs_f64()));

        let (stage, started) = (Stage::Lyrics, Instant::now());
        let lyrics = match self.lyrics.as_ref() {
            Some(files) if !vocal_activity.is_empty() => {
                let mut transcriber =
                    LyricsTranscriber::load(&files.runtime, &files.model, self.threads)?;

                transcriber.transcribe(
                    &vocals_16k,
                    &vocal_activity,
                    &mut stage_control(cancel, stage, report),
                )?
            }
            Some(_) => Lyrics {
                language: None,
                segments: Vec::new(),
                note: Some("no vocals".into()),
            },
            None => Lyrics {
                language: None,
                segments: Vec::new(),
                note: Some("no lyrics model".into()),
            },
        };
        timings.push((stage, started.elapsed().as_secs_f64()));

        let (stage, started) = (Stage::Features, Instant::now());
        let mix_48k = nodaw_dsp::sampler::wav::resample(stereo, 2, rate, 48_000)
            .map_err(AnalysisError::Failed)?;
        let k_weighted = nodaw_dsp::analysis::loudness::k_weighted(&mix_48k);
        let vocals_48k = nodaw_dsp::sampler::wav::resample(
            stems.get("vocals").unwrap_or_default(),
            2,
            rate,
            48_000,
        )
        .map_err(AnalysisError::Failed)?;
        let vocals_k_weighted = nodaw_dsp::analysis::loudness::k_weighted(&vocals_48k);
        let bars = features::bar_features(&BarInputs {
            bars: &grid.bars,
            beats_per_bar: grid.grid.beats_per_bar,
            cqt: &cqt,
            chords: &chords,
            mix_22k: &mix_22k,
            k_weighted_48k: &k_weighted,
            vocals_k_weighted_48k: &vocals_k_weighted,
            vocals: &vocal_activity,
            drums: &drums,
            notes: [&notes.bass, &notes.vocals, &notes.other],
        });
        report(stage, 1.0, 1.0);
        timings.push((stage, started.elapsed().as_secs_f64()));

        let analysis = SongAnalysis {
            version: PIPELINE_VERSION,
            sha256: sha256.to_string(),
            duration_seconds: round3(duration),
            sample_rate: rate,
            models: self.models.clone(),
            grid: grid.grid,
            key,
            chords: chords
                .into_iter()
                .map(|chord| ChordSpan {
                    start: round3(chord.start),
                    end: round3(chord.end),
                    label: chord.label,
                    root: chord.root,
                    quality: chord.quality,
                    bass: chord.bass,
                    confidence: super::analysis::round2(chord.confidence),
                })
                .collect(),
            notes,
            drums,
            vocal_activity,
            vocal_contour,
            lyrics,
            bars,
            stems: StemFiles {
                drums: String::new(),
                bass: String::new(),
                other: String::new(),
                vocals: String::new(),
                vocals_clean: Vec::new(),
            },
            vocal_separation: "demucs".into(),
        };

        Ok(AnalysisResult {
            analysis,
            stems,
            timings,
        })
    }
}

impl MusicAnalyzer {
    fn session(&self, path: &std::path::Path) -> Result<ort::session::Session, AnalysisError> {
        crate::onnx::lean_session(path, self.threads).map_err(AnalysisError::Failed)
    }
}

fn stage_control<'a>(
    cancel: &'a AtomicBool,
    stage: Stage,
    report: &'a mut dyn FnMut(Stage, f32, f32),
) -> Control<'a> {
    let (offset, weight) = (stage.offset(), stage.weight());

    Control::new(cancel, move |fraction| {
        report(stage, fraction, offset + weight * fraction)
    })
}

fn mono(stereo: &[f32]) -> Vec<f32> {
    stereo
        .chunks_exact(2)
        .map(|frame| 0.5 * (frame[0] + frame[1]))
        .collect()
}

fn resample(mono: &[f32], from: u32, to: u32) -> Result<Vec<f32>, AnalysisError> {
    nodaw_dsp::sampler::wav::resample(mono, 1, from, to).map_err(AnalysisError::Failed)
}

fn stem_22k(stems: &Stems, name: &str) -> Result<Vec<f32>, AnalysisError> {
    resample(
        &mono(stems.get(name).unwrap_or_default()),
        separation::SAMPLE_RATE,
        notes::SAMPLE_RATE,
    )
}

const _: () = assert!(beats::SAMPLE_RATE == cqt::SAMPLE_RATE);
const _: () = assert!(lyrics::SAMPLE_RATE == contour::SAMPLE_RATE);

//! The vocal's pitch contour: SwiftF0 over the vocal stem at
//! 16 kHz, a pitch and a voicing confidence every 16 ms, gathered into one
//! entry per sung beat — the median pitch of its voiced frames (fractional
//! MIDI, cents kept), the share of the beat that is voiced and their mean
//! confidence. Basic Pitch's notes stay the melody; this is the register and
//! its peaks, where segmenting a contour into notes would only add errors.
//!
//! The windowing follows swift-f0 0.3.0 (`SwiftF0.detect`), Copyright 2025-2026
//! Lars Nieradzik, MIT (LICENSE-swift-f0.txt in the `music-analysis` pack):
//! windows of 1875 frames with 11 frames of context before and 10 after, so
//! every frame sees the receptive field it would see in one pass, and frames
//! whose audio peaks under 1e-3 count as silent. Changes: rewritten in Rust,
//! the loudness output left out.

use ort::session::Session;
use ort::value::Tensor;

use super::analysis::{round2, round3, TimeSpan, VocalBeat};
use super::{checkpoint, onnx_error, AnalysisError, Control};

pub const SAMPLE_RATE: u32 = 16_000;

const HOP: usize = 256;
const WINDOW_FRAMES: usize = 1875;
const LEFT_FRAMES: usize = 11;
const LOOKAHEAD_FRAMES: usize = 10;
const SILENCE_PEAK: f32 = 1e-3;
const VOICED: f32 = 0.5;
const MIN_HZ: f32 = 60.0;
const MAX_HZ: f32 = 1400.0;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct PitchFrame {
    pub hz: f32,
    pub confidence: f32,
}

impl PitchFrame {
    pub fn seconds(index: usize) -> f64 {
        (index * HOP) as f64 / f64::from(SAMPLE_RATE)
    }
}

pub struct PitchTracker {
    session: Session,
}

impl PitchTracker {
    pub fn new(session: Session) -> Self {
        Self { session }
    }

    pub fn track(
        &mut self,
        mono: &[f32],
        control: &mut Control,
    ) -> Result<Vec<PitchFrame>, AnalysisError> {
        let count = (mono.len() / HOP).max(1);
        let mut frames = Vec::with_capacity(count);

        for start in (0..count).step_by(WINDOW_FRAMES) {
            checkpoint(control)?;

            let end = (start + WINDOW_FRAMES).min(count);
            let left = start.saturating_sub(LEFT_FRAMES);
            let to = if end < count {
                ((end + LOOKAHEAD_FRAMES) * HOP).min(mono.len())
            } else {
                mono.len()
            };
            let window = &mono[(left * HOP).min(to)..to];
            let (pitch, confidence) = self.run(window)?;

            for frame in (start - left)..(end - left) {
                let hop =
                    &window[(frame * HOP).min(window.len())..((frame + 1) * HOP).min(window.len())];
                let silent = hop
                    .iter()
                    .fold(0.0f32, |peak, sample| peak.max(sample.abs()))
                    < SILENCE_PEAK;

                frames.push(PitchFrame {
                    hz: pitch.get(frame).copied().unwrap_or(0.0),
                    confidence: if silent {
                        0.0
                    } else {
                        confidence.get(frame).copied().unwrap_or(0.0)
                    },
                });
            }

            control.progress(end as f32 / count as f32);
        }

        Ok(frames)
    }

    fn run(&mut self, window: &[f32]) -> Result<(Vec<f32>, Vec<f32>), AnalysisError> {
        let mut audio = window.to_vec();

        audio.resize(audio.len().max(HOP), 0.0);

        let audio = Tensor::from_array(([1usize, audio.len()], audio)).map_err(onnx_error)?;
        let fmin = Tensor::from_array(([0usize; 0], vec![MIN_HZ])).map_err(onnx_error)?;
        let fmax = Tensor::from_array(([0usize; 0], vec![MAX_HZ])).map_err(onnx_error)?;
        let outputs = self
            .session
            .run(ort::inputs!["audio" => audio, "fmin" => fmin, "fmax" => fmax])
            .map_err(onnx_error)?;
        let (_, pitch) = outputs["pitch"]
            .try_extract_tensor::<f64>()
            .map_err(onnx_error)?;
        let (_, confidence) = outputs["confidence"]
            .try_extract_tensor::<f32>()
            .map_err(onnx_error)?;

        Ok((
            pitch.iter().map(|hz| *hz as f32).collect(),
            confidence.to_vec(),
        ))
    }
}

pub fn beat_contour(
    frames: &[PitchFrame],
    beats: &[f64],
    duration: f64,
    activity: &[TimeSpan],
) -> Vec<VocalBeat> {
    let mut intervals: Vec<f64> = beats.windows(2).map(|pair| pair[1] - pair[0]).collect();

    intervals.sort_by(f64::total_cmp);

    let median = intervals.get(intervals.len() / 2).copied().unwrap_or(0.5);
    let frame_seconds = HOP as f64 / f64::from(SAMPLE_RATE);

    beats
        .iter()
        .enumerate()
        .filter_map(|(index, &start)| {
            let end = beats
                .get(index + 1)
                .copied()
                .unwrap_or((start + median).min(duration));

            if end <= start
                || !activity
                    .iter()
                    .any(|span| span.start < end && start < span.end)
            {
                return None;
            }

            let first = (start / frame_seconds).ceil() as usize;
            let last = ((end / frame_seconds).ceil() as usize).min(frames.len());
            let mut pitches = Vec::new();
            let mut confidence = 0.0f32;

            for (index, frame) in frames.iter().enumerate().take(last).skip(first) {
                let time = PitchFrame::seconds(index);

                if frame.confidence >= VOICED
                    && frame.hz > 0.0
                    && activity
                        .iter()
                        .any(|span| span.start <= time && time < span.end)
                {
                    pitches.push(midi(frame.hz));
                    confidence += frame.confidence;
                }
            }

            if pitches.is_empty() {
                return None;
            }

            let voiced = pitches.len() as f32 / last.saturating_sub(first).max(1) as f32;

            confidence /= pitches.len() as f32;
            pitches.sort_by(f32::total_cmp);

            Some(VocalBeat {
                start: round3(start),
                end: round3(end),
                pitch: round2(pitches[pitches.len() / 2]),
                voiced: round2(voiced.min(1.0)),
                confidence: round2(confidence),
            })
        })
        .collect()
}

fn midi(hz: f32) -> f32 {
    69.0 + 12.0 * (hz / 440.0).log2()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn frames(seconds: f64, voice: impl Fn(f64) -> Option<f32>) -> Vec<PitchFrame> {
        (0..(seconds / 0.016) as usize)
            .map(|index| match voice(PitchFrame::seconds(index)) {
                Some(hz) => PitchFrame {
                    hz,
                    confidence: 0.9,
                },
                None => PitchFrame {
                    hz: 0.0,
                    confidence: 0.1,
                },
            })
            .collect()
    }

    #[test]
    fn sung_beats_carry_their_median_pitch_and_voiced_share() {
        let frames = frames(8.0, |time| {
            (time.fract() < 0.5 || time < 2.0).then_some(440.0)
        });
        let beats: Vec<f64> = (0..8).map(f64::from).collect();
        let activity = [TimeSpan {
            start: 2.0,
            end: 6.0,
        }];
        let contour = beat_contour(&frames, &beats, 8.0, &activity);

        assert_eq!(contour.len(), 4);
        assert_eq!(contour[0].start, 2.0);
        assert_eq!(contour[0].pitch, 69.0);
        assert!(
            (contour[0].voiced - 0.5).abs() < 0.05,
            "{}",
            contour[0].voiced
        );
        assert_eq!(contour[0].confidence, 0.9);
    }

    #[test]
    fn a_beat_without_voiced_frames_is_left_out() {
        let frames = frames(4.0, |time| (time < 1.0).then_some(220.0));
        let activity = [TimeSpan {
            start: 0.0,
            end: 4.0,
        }];
        let contour = beat_contour(&frames, &[0.0, 1.0, 2.0, 3.0], 4.0, &activity);

        assert_eq!(contour.len(), 1);
        assert_eq!(contour[0].pitch, 57.0);
    }
}

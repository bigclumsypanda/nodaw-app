//! Note transcription with Basic Pitch (Spotify, Apache-2.0):
//! `nmp.onnx` over 22.05 kHz mono in windows of 43 844 samples overlapping by
//! 30 frames (`basic_pitch.inference.run_inference`), and a port of its note
//! creation (`basic_pitch.note_creation.output_to_notes_polyphonic` with the
//! inferred onsets and the melodia trick).
//!
//! Ported from basic-pitch 0.4.0, Copyright 2022 Spotify AB, licensed under
//! the Apache License, Version 2.0 (LICENSE-basic-pitch.txt and
//! NOTICE-basic-pitch.txt in the `music-analysis` pack). Changes: rewritten
//! in Rust; pitch bends and MIDI writing left out.

use ort::session::Session;
use ort::value::Tensor;

use super::{checkpoint, onnx_error, AnalysisError, Control};

pub const SAMPLE_RATE: u32 = 22_050;

const FFT_HOP: usize = 256;
const WINDOW: usize = 43_844;
const OVERLAP_FRAMES: usize = 30;
const FRAMES_PER_WINDOW: usize = 172;
const PITCHES: usize = 88;
const MIDI_OFFSET: u8 = 21;
const ENERGY_TOLERANCE: usize = 11;
const ANNOTATION_FPS: usize = 86;

#[derive(Debug, Clone, Copy)]
pub struct NoteSettings {
    pub onset_threshold: f32,
    pub frame_threshold: f32,
    pub minimum_seconds: f64,
    pub min_hz: Option<f64>,
    pub max_hz: Option<f64>,
}

impl NoteSettings {
    pub const fn band(min_hz: Option<f64>, max_hz: Option<f64>) -> Self {
        Self {
            onset_threshold: 0.6,
            frame_threshold: 0.35,
            minimum_seconds: 0.12,
            min_hz,
            max_hz,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct RawNote {
    pub start: f64,
    pub end: f64,
    pub pitch: u8,
    pub amplitude: f32,
}

pub struct Posteriorgrams {
    pub frames: usize,
    pub note: Vec<f32>,
    pub onset: Vec<f32>,
}

pub struct NoteTranscriber {
    session: Session,
}

impl NoteTranscriber {
    pub fn new(session: Session) -> Self {
        Self { session }
    }

    pub fn transcribe(
        &mut self,
        mono: &[f32],
        settings: &NoteSettings,
        control: &mut Control,
    ) -> Result<Vec<RawNote>, AnalysisError> {
        let grams = self.posteriorgrams(mono, control)?;

        Ok(notes_from(&grams, settings))
    }

    pub fn posteriorgrams(
        &mut self,
        mono: &[f32],
        control: &mut Control,
    ) -> Result<Posteriorgrams, AnalysisError> {
        let overlap = OVERLAP_FRAMES * FFT_HOP;
        let hop = WINDOW - overlap;
        let mut padded = vec![0.0f32; overlap / 2];

        padded.extend_from_slice(mono);

        let starts: Vec<usize> = (0..padded.len()).step_by(hop).collect();
        let trim = OVERLAP_FRAMES / 2;
        let kept = FRAMES_PER_WINDOW - 2 * trim;
        let wanted = mono.len() * ANNOTATION_FPS / SAMPLE_RATE as usize;
        let mut note = Vec::with_capacity(starts.len() * kept * PITCHES);
        let mut onset = Vec::with_capacity(starts.len() * kept * PITCHES);
        const BATCH: usize = 8;

        for (batch_index, batch) in starts.chunks(BATCH).enumerate() {
            checkpoint(control)?;

            let mut input = vec![0.0f32; batch.len() * WINDOW];

            for (slot, &start) in batch.iter().enumerate() {
                let end = (start + WINDOW).min(padded.len());

                input[slot * WINDOW..slot * WINDOW + end - start]
                    .copy_from_slice(&padded[start..end]);
            }

            let tensor =
                Tensor::from_array(([batch.len(), WINDOW, 1usize], input)).map_err(onnx_error)?;
            let outputs = self
                .session
                .run(ort::inputs!["serving_default_input_2:0" => tensor])
                .map_err(onnx_error)?;
            let (_, notes) = outputs["StatefulPartitionedCall:1"]
                .try_extract_tensor::<f32>()
                .map_err(onnx_error)?;
            let (_, onsets) = outputs["StatefulPartitionedCall:2"]
                .try_extract_tensor::<f32>()
                .map_err(onnx_error)?;

            for slot in 0..batch.len() {
                let from = (slot * FRAMES_PER_WINDOW + trim) * PITCHES;
                let to = from + kept * PITCHES;

                note.extend_from_slice(&notes[from..to]);
                onset.extend_from_slice(&onsets[from..to]);
            }

            control.progress(
                ((batch_index + 1) * BATCH).min(starts.len()) as f32 / starts.len() as f32,
            );
        }

        let frames = wanted.min(note.len() / PITCHES);

        note.truncate(frames * PITCHES);
        onset.truncate(frames * PITCHES);

        Ok(Posteriorgrams {
            frames,
            note,
            onset,
        })
    }
}

pub fn notes_from(grams: &Posteriorgrams, settings: &NoteSettings) -> Vec<RawNote> {
    let frames = grams.frames;

    if frames < 3 {
        return Vec::new();
    }

    let mut note = grams.note.clone();
    let mut onset = grams.onset.clone();

    constrain_frequency(&mut onset, &mut note, frames, settings);

    let onset = inferred_onsets(&onset, &note, frames);
    let minimum = (settings.minimum_seconds * SAMPLE_RATE as f64 / FFT_HOP as f64).round() as usize;
    let threshold = settings.frame_threshold;
    let mut remaining = note.clone();
    let mut events: Vec<(usize, usize, usize, f32)> = Vec::new();
    let at = |frame: usize, pitch: usize| frame * PITCHES + pitch;

    let mut peaks = Vec::new();

    for frame in 1..frames - 1 {
        for pitch in 0..PITCHES {
            let value = onset[at(frame, pitch)];

            if value > onset[at(frame - 1, pitch)]
                && value > onset[at(frame + 1, pitch)]
                && value >= settings.onset_threshold
            {
                peaks.push((frame, pitch));
            }
        }
    }

    for &(start, pitch) in peaks.iter().rev() {
        if start >= frames - 1 {
            continue;
        }

        let mut index = start + 1;
        let mut quiet = 0;

        while index < frames - 1 && quiet < ENERGY_TOLERANCE {
            if remaining[at(index, pitch)] < threshold {
                quiet += 1;
            } else {
                quiet = 0;
            }

            index += 1;
        }

        index -= quiet;

        if index - start <= minimum {
            continue;
        }

        clear(&mut remaining, start, index, pitch);
        events.push((start, index, pitch, mean(&note, start, index, pitch)));
    }

    while let Some((peak, value)) = remaining.iter().copied().enumerate().fold(
        None,
        |best: Option<(usize, f32)>, (index, value)| match best {
            Some((_, top)) if top >= value => best,
            _ => Some((index, value)),
        },
    ) {
        if value <= threshold {
            break;
        }

        let (middle, pitch) = (peak / PITCHES, peak % PITCHES);

        remaining[peak] = 0.0;

        let mut index = middle + 1;
        let mut quiet = 0;

        while index < frames - 1 && quiet < ENERGY_TOLERANCE {
            if remaining[at(index, pitch)] < threshold {
                quiet += 1;
            } else {
                quiet = 0;
            }

            clear(&mut remaining, index, index + 1, pitch);
            index += 1;
        }

        let end = index - 1 - quiet;
        let mut index = middle as isize - 1;
        let mut quiet = 0;

        while index > 0 && quiet < ENERGY_TOLERANCE {
            if remaining[at(index as usize, pitch)] < threshold {
                quiet += 1;
            } else {
                quiet = 0;
            }

            clear(&mut remaining, index as usize, index as usize + 1, pitch);
            index -= 1;
        }

        let start = (index + 1 + quiet as isize).max(0) as usize;

        if end <= start || end - start <= minimum {
            continue;
        }

        events.push((start, end, pitch, mean(&note, start, end, pitch)));
    }

    events
        .into_iter()
        .map(|(start, end, pitch, amplitude)| RawNote {
            start: frame_time(start),
            end: frame_time(end),
            pitch: pitch as u8 + MIDI_OFFSET,
            amplitude,
        })
        .collect()
}

fn clear(remaining: &mut [f32], from: usize, to: usize, pitch: usize) {
    for frame in from..to {
        let base = frame * PITCHES;

        remaining[base + pitch] = 0.0;

        if pitch + 1 < PITCHES {
            remaining[base + pitch + 1] = 0.0;
        }

        if pitch > 0 {
            remaining[base + pitch - 1] = 0.0;
        }
    }
}

fn mean(note: &[f32], from: usize, to: usize, pitch: usize) -> f32 {
    let sum: f32 = (from..to).map(|frame| note[frame * PITCHES + pitch]).sum();

    sum / (to - from).max(1) as f32
}

fn constrain_frequency(
    onset: &mut [f32],
    note: &mut [f32],
    frames: usize,
    settings: &NoteSettings,
) {
    let index = |hz: f64| {
        ((12.0 * (hz / 440.0).log2() + 69.0) - f64::from(MIDI_OFFSET))
            .round()
            .clamp(0.0, PITCHES as f64) as usize
    };
    let upper = settings.max_hz.map(index).unwrap_or(PITCHES);
    let lower = settings.min_hz.map(index).unwrap_or(0);

    for frame in 0..frames {
        for pitch in (0..lower).chain(upper..PITCHES) {
            onset[frame * PITCHES + pitch] = 0.0;
            note[frame * PITCHES + pitch] = 0.0;
        }
    }
}

fn inferred_onsets(onset: &[f32], note: &[f32], frames: usize) -> Vec<f32> {
    let mut diff = vec![0.0f32; frames * PITCHES];

    for frame in 2..frames {
        for pitch in 0..PITCHES {
            let value = note[frame * PITCHES + pitch];
            let one = value - note[(frame - 1) * PITCHES + pitch];
            let two = value - note[(frame - 2) * PITCHES + pitch];

            diff[frame * PITCHES + pitch] = one.min(two).max(0.0);
        }
    }

    let onset_max = onset.iter().copied().fold(0.0f32, f32::max);
    let diff_max = diff.iter().copied().fold(0.0f32, f32::max);
    let scale = if diff_max > 0.0 {
        onset_max / diff_max
    } else {
        0.0
    };

    onset
        .iter()
        .zip(&diff)
        .map(|(value, rise)| value.max(rise * scale))
        .collect()
}

fn frame_time(frame: usize) -> f64 {
    let hop = FFT_HOP as f64 / SAMPLE_RATE as f64;
    let offset = hop * (FRAMES_PER_WINDOW as f64 - WINDOW as f64 / FFT_HOP as f64) + 0.0018;
    let window = (frame / FRAMES_PER_WINDOW) as f64;

    frame as f64 * hop - offset * window
}

#[cfg(test)]
mod tests {
    use super::*;

    fn grams(frames: usize, active: &[(usize, usize, usize)]) -> Posteriorgrams {
        let mut note = vec![0.0f32; frames * PITCHES];
        let mut onset = vec![0.0f32; frames * PITCHES];

        for &(start, end, pitch) in active {
            for frame in start..end {
                note[frame * PITCHES + pitch] = 0.8;
            }

            onset[start * PITCHES + pitch] = 0.9;
        }

        Posteriorgrams {
            frames,
            note,
            onset,
        }
    }

    #[test]
    fn sustained_activations_become_notes_and_blips_do_not() {
        let settings = NoteSettings::band(None, None);
        let notes = notes_from(&grams(200, &[(20, 60, 39), (100, 104, 50)]), &settings);

        assert_eq!(notes.len(), 1);
        assert_eq!(notes[0].pitch, 60);
        assert!((notes[0].start - 20.0 * 256.0 / 22_050.0).abs() < 1e-9);
        assert!((notes[0].amplitude - 0.8).abs() < 1e-6);
    }

    #[test]
    fn the_band_limit_silences_other_pitches() {
        let settings = NoteSettings::band(Some(80.0), Some(400.0));
        let notes = notes_from(&grams(200, &[(20, 60, 39), (20, 60, 10)]), &settings);

        assert!(!notes.is_empty() && notes.iter().all(|note| note.pitch == 60));
    }
}

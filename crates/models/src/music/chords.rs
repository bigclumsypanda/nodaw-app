// lv-chordia (Music X Lab, MIT): ChordNets run as an ONNX ensemble; `XHMMDecoder.decode` is ported.

use std::path::Path;

use ort::session::Session;
use ort::value::Tensor;
use serde::Deserialize;

use super::cqt::{CqtFrames, BINS};
use super::{checkpoint, onnx_error, AnalysisError, Control};

const HEADS: [&str; 6] = [
    "triad",
    "bass",
    "seventh",
    "ninth",
    "eleventh",
    "thirteenth",
];
const NOTE_NAMES: [&str; 12] = [
    "C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B",
];

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ChordTableFile {
    hop_length: usize,
    sample_rate: u32,
    cqt: CqtSlice,
    change_penalty: f64,
    labels: Vec<String>,
    components: Vec<[i32; 6]>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CqtSlice {
    slice_start: usize,
    slice_bins: usize,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Chord {
    pub start: f64,
    pub end: f64,
    pub label: String,
    pub root: Option<u8>,
    pub quality: String,
    pub bass: Option<u8>,
    pub confidence: f32,
}

pub struct ChordRecognizer {
    session: Session,
    table: ChordTableFile,
}

impl ChordRecognizer {
    pub fn new(session: Session, table_path: &Path) -> Result<Self, String> {
        let text = std::fs::read_to_string(table_path)
            .map_err(|error| format!("cannot read {}: {error}", table_path.display()))?;
        let table: ChordTableFile =
            serde_json::from_str(&text).map_err(|error| format!("invalid chord table: {error}"))?;

        if table.labels.len() != table.components.len()
            || table.cqt.slice_start + table.cqt.slice_bins > BINS
            || table.sample_rate != super::cqt::SAMPLE_RATE
            || table.hop_length != super::cqt::HOP
        {
            return Err("the chord table does not match the CQT front end".into());
        }

        Ok(Self { session, table })
    }

    pub fn recognize(
        &mut self,
        cqt: &CqtFrames,
        control: &mut Control,
    ) -> Result<Vec<Chord>, AnalysisError> {
        let heads = self.posteriors(cqt, control)?;
        let path = self.viterbi(&heads, cqt.frames);
        let seconds = self.table.hop_length as f64 / f64::from(self.table.sample_rate);
        let mut chords = Vec::new();
        let mut start = 0;

        for frame in 0..path.len() {
            if frame + 1 < path.len() && path[frame + 1] == path[frame] {
                continue;
            }

            let index = path[frame];
            let triad = self.table.components[index][0] as usize;
            let confidence = (start..=frame).map(|f| heads.at(0, f, triad)).sum::<f32>()
                / (frame + 1 - start) as f32;
            let (label, root, quality, bass) = canonical(&self.table.labels[index]);

            chords.push(Chord {
                start: start as f64 * seconds,
                end: (frame + 1) as f64 * seconds,
                label,
                root,
                quality,
                bass,
                confidence,
            });
            start = frame + 1;
        }

        Ok(chords)
    }

    // The whole song goes through at once: the networks' instance norms take statistics over the full input.
    fn posteriors(
        &mut self,
        cqt: &CqtFrames,
        control: &mut Control,
    ) -> Result<Heads, AnalysisError> {
        checkpoint(control)?;

        let (from, width) = (self.table.cqt.slice_start, self.table.cqt.slice_bins);
        let mut heads = Heads::default();
        let mut input = Vec::with_capacity(cqt.frames * width);

        for frame in 0..cqt.frames {
            input.extend_from_slice(&cqt.frame(frame)[from..from + width]);
        }

        let tensor = Tensor::from_array(([cqt.frames, width], input)).map_err(onnx_error)?;
        let outputs = self
            .session
            .run(ort::inputs!["cqt" => tensor])
            .map_err(onnx_error)?;

        for (index, name) in HEADS.iter().enumerate() {
            let (shape, values) = outputs[*name]
                .try_extract_tensor::<f32>()
                .map_err(onnx_error)?;

            heads.widths[index] = shape[1] as usize;
            heads.values[index] = values.to_vec();
        }

        control.progress(1.0);

        Ok(heads)
    }

    fn viterbi(&self, heads: &Heads, frames: usize) -> Vec<usize> {
        let chords = self.table.components.len();
        let penalty = self.table.change_penalty;
        let observation = |frame: usize, chord: usize| -> f64 {
            let parts = &self.table.components[chord];
            let mut value = ln(heads.at(0, frame, parts[0] as usize))
                + ln(heads.at(1, frame, parts[1] as usize));

            for head in 0..4 {
                if parts[head + 2] >= 0 {
                    value += ln(heads.at(head + 2, frame, parts[head + 2] as usize));
                }
            }

            value
        };

        if frames == 0 {
            return Vec::new();
        }

        let mut previous: Vec<f64> = (0..chords)
            .map(|chord| {
                if chord == 0 {
                    observation(0, 0)
                } else {
                    f64::NEG_INFINITY
                }
            })
            .collect();
        let mut back = vec![0u32; frames * chords];
        let mut current = vec![0.0f64; chords];

        for frame in 1..frames {
            let best = argmax(&previous);
            let change = previous[best] - penalty;

            for chord in 0..chords {
                let stay = previous[chord];
                let (score, from) = if stay > change {
                    (stay, chord)
                } else {
                    (change, best)
                };

                current[chord] = score + observation(frame, chord);
                back[frame * chords + chord] = from as u32;
            }

            std::mem::swap(&mut previous, &mut current);
        }

        let mut path = vec![0usize; frames];

        path[frames - 1] = argmax(&previous);

        for frame in (0..frames - 1).rev() {
            path[frame] = back[(frame + 1) * chords + path[frame + 1]] as usize;
        }

        path
    }
}

#[derive(Default)]
struct Heads {
    widths: [usize; 6],
    values: [Vec<f32>; 6],
}

impl Heads {
    fn at(&self, head: usize, frame: usize, index: usize) -> f32 {
        self.values[head]
            .get(frame * self.widths[head] + index)
            .copied()
            .unwrap_or(0.0)
    }
}

fn ln(value: f32) -> f64 {
    f64::from(value).ln()
}

fn argmax(values: &[f64]) -> usize {
    values
        .iter()
        .enumerate()
        .fold((0, f64::NEG_INFINITY), |best, (index, &value)| {
            if value > best.1 {
                (index, value)
            } else {
                best
            }
        })
        .0
}

pub fn canonical(label: &str) -> (String, Option<u8>, String, Option<u8>) {
    let Some((root_name, rest)) = label.split_once(':') else {
        return ("N".into(), None, "N".into(), None);
    };
    let Some(root) = NOTE_NAMES.iter().position(|name| *name == root_name) else {
        return ("N".into(), None, "N".into(), None);
    };
    let (quality, inversion) = match rest.split_once('/') {
        Some((quality, interval)) => (quality, Some(interval)),
        None => (rest, None),
    };
    let bass = inversion
        .and_then(interval_semitones)
        .map(|semitones| ((root + semitones) % 12) as u8);
    let label = match bass {
        Some(bass) => format!("{root_name}:{quality}/{}", NOTE_NAMES[bass as usize]),
        None => format!("{root_name}:{quality}"),
    };

    (label, Some(root as u8), quality.to_string(), bass)
}

fn interval_semitones(interval: &str) -> Option<usize> {
    Some(match interval {
        "2" => 2,
        "b3" => 3,
        "3" => 4,
        "4" => 5,
        "5" => 7,
        "b7" => 10,
        "7" => 11,
        _ => return None,
    })
}

pub fn note_name(pitch_class: u8) -> &'static str {
    NOTE_NAMES[usize::from(pitch_class % 12)]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn labels_become_canonical_with_absolute_bass_notes() {
        assert_eq!(
            canonical("B:maj/5"),
            ("B:maj/F#".into(), Some(11), "maj".into(), Some(6))
        );
        assert_eq!(
            canonical("Eb:min7"),
            ("Eb:min7".into(), Some(3), "min7".into(), None)
        );
        assert_eq!(
            canonical("A:min/b3"),
            ("A:min/C".into(), Some(9), "min".into(), Some(0))
        );
        assert_eq!(canonical("N"), ("N".into(), None, "N".into(), None));
    }
}

use super::analysis::{round2, KeyEstimate, NoteEvent};
use super::chords::{note_name, Chord};
use super::cqt::{CqtFrames, BINS};

const MAJOR: [f32; 12] = [
    6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88,
];
const MINOR: [f32; 12] = [
    6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17,
];
const FIRST_PITCH_CLASS: usize = 6;
const TONIC_WEIGHT: f32 = 0.5;
const FIRST_CHORD_BONUS: f32 = 0.1;
const SOFTMAX_TEMPERATURE: f32 = 0.05;
const MAJOR_TRIADS: [(u8, Family); 7] = [
    (0, Family::Major),
    (2, Family::Minor),
    (4, Family::Minor),
    (5, Family::Major),
    (7, Family::Major),
    (9, Family::Minor),
    (11, Family::Diminished),
];
const MINOR_TRIADS: [(u8, Family); 9] = [
    (0, Family::Minor),
    (2, Family::Diminished),
    (3, Family::Major),
    (5, Family::Minor),
    (7, Family::Minor),
    (7, Family::Major),
    (8, Family::Major),
    (10, Family::Major),
    (11, Family::Diminished),
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Family {
    Major,
    Minor,
    Diminished,
}

fn family(quality: &str) -> Family {
    if quality.starts_with("dim") || quality.starts_with("hdim") {
        Family::Diminished
    } else if quality.starts_with("min") {
        Family::Minor
    } else {
        Family::Major
    }
}

pub fn frame_chroma(frame: &[f32]) -> [f32; 12] {
    let mut chroma = [0.0f32; 12];

    for (bin, value) in frame.iter().enumerate().take(BINS) {
        let semitone = (bin + 1) / 3;

        chroma[(FIRST_PITCH_CLASS + semitone) % 12] += value;
    }

    chroma
}

pub fn estimate(cqt: &CqtFrames, chords: &[Chord], bass: &[NoteEvent]) -> KeyEstimate {
    let mut chroma = [0.0f32; 12];

    for frame in 0..cqt.frames {
        let values = frame_chroma(cqt.frame(frame));

        for (sum, value) in chroma.iter_mut().zip(values) {
            *sum += value;
        }
    }

    let mut chord_tones = [0.0f32; 12];

    for chord in chords {
        let Some(root) = chord.root else {
            continue;
        };
        let length = (chord.end - chord.start) as f32;
        let third = if is_minor(&chord.quality) { 3 } else { 4 };

        chord_tones[usize::from(root)] += length;
        chord_tones[(usize::from(root) + third) % 12] += 0.5 * length;
        chord_tones[(usize::from(root) + 7) % 12] += 0.5 * length;
    }

    let mut bass_tones = [0.0f32; 12];

    for note in bass {
        bass_tones[usize::from(note.pitch % 12)] += (note.end - note.start) as f32;
    }

    let evidence: Vec<f32> = normalized(chroma)
        .iter()
        .zip(normalized(chord_tones))
        .zip(normalized(bass_tones))
        .map(|((chroma, chord), bass)| 0.5 * chroma + 0.25 * chord + 0.25 * bass)
        .collect();
    let chord_time: f32 = chords
        .iter()
        .filter(|chord| chord.root.is_some())
        .map(|chord| (chord.end - chord.start) as f32)
        .sum();
    let first = chords.iter().find(|chord| chord.root.is_some());
    let mut scores = Vec::with_capacity(24);

    for minor in [false, true] {
        let profile = if minor { MINOR } else { MAJOR };
        let triads: &[(u8, Family)] = if minor { &MINOR_TRIADS } else { &MAJOR_TRIADS };

        for tonic in 0..12u8 {
            let rotated: Vec<f32> = (0..12)
                .map(|pitch| profile[(pitch + 12 - usize::from(tonic)) % 12])
                .collect();
            let mut fit = 0.0;

            for chord in chords {
                let Some(root) = chord.root else {
                    continue;
                };
                let degree = (root + 12 - tonic) % 12;
                let kind = family(&chord.quality);
                let length = (chord.end - chord.start) as f32;

                if triads.contains(&(degree, kind)) {
                    fit += length;
                }

                if degree == 0 && kind == triads[0].1 {
                    fit += TONIC_WEIGHT * length;
                }
            }

            let fit = if chord_time > 0.0 {
                fit / chord_time
            } else {
                0.0
            };
            let opens = first.is_some_and(|chord| {
                chord.root == Some(tonic) && family(&chord.quality) == triads[0].1
            });
            let bonus = if opens { FIRST_CHORD_BONUS } else { 0.0 };

            scores.push((
                0.5 * pearson(&evidence, &rotated) + 0.5 * fit + bonus,
                tonic,
                minor,
            ));
        }
    }

    let best = scores.iter().copied().fold(
        scores[0],
        |best, score| if score.0 > best.0 { score } else { best },
    );
    let total: f32 = scores
        .iter()
        .map(|(score, _, _)| ((score - best.0) / SOFTMAX_TEMPERATURE).exp())
        .sum();

    KeyEstimate {
        tonic: best.1,
        tonic_name: note_name(best.1).to_string(),
        mode: if best.2 {
            "minor".into()
        } else {
            "major".into()
        },
        confidence: round2(1.0 / total.max(1.0)),
    }
}

fn is_minor(quality: &str) -> bool {
    family(quality) != Family::Major
}

fn normalized(values: [f32; 12]) -> [f32; 12] {
    let sum: f32 = values.iter().sum();

    if sum <= 0.0 {
        return [0.0; 12];
    }

    values.map(|value| value / sum)
}

fn pearson(left: &[f32], right: &[f32]) -> f32 {
    let mean = |values: &[f32]| values.iter().sum::<f32>() / values.len() as f32;
    let (left_mean, right_mean) = (mean(left), mean(right));
    let mut covariance = 0.0;
    let mut left_variance = 0.0;
    let mut right_variance = 0.0;

    for (a, b) in left.iter().zip(right) {
        covariance += (a - left_mean) * (b - right_mean);
        left_variance += (a - left_mean).powi(2);
        right_variance += (b - right_mean).powi(2);
    }

    let denominator = (left_variance * right_variance).sqrt();

    if denominator > 0.0 {
        covariance / denominator
    } else {
        0.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn chord(start: f64, root: u8, quality: &str) -> Chord {
        Chord {
            start,
            end: start + 2.0,
            label: String::new(),
            root: Some(root),
            quality: quality.into(),
            bass: None,
            confidence: 1.0,
        }
    }

    fn empty_cqt() -> CqtFrames {
        CqtFrames {
            frames: 0,
            data: Vec::new(),
        }
    }

    #[test]
    fn an_f_sharp_major_loop_is_f_sharp_major() {
        let chords: Vec<Chord> = [(6, "maj"), (11, "maj"), (6, "maj"), (3, "min")]
            .iter()
            .cycle()
            .take(16)
            .enumerate()
            .map(|(index, (root, quality))| chord(index as f64 * 2.0, *root, quality))
            .collect();
        let key = estimate(&empty_cqt(), &chords, &[]);

        assert_eq!(
            (key.tonic_name.as_str(), key.mode.as_str()),
            ("F#", "major")
        );
        assert!(key.confidence > 0.3);
    }

    #[test]
    fn a_minor_progression_is_minor() {
        let chords: Vec<Chord> = [(9, "min"), (2, "min"), (4, "maj"), (9, "min")]
            .iter()
            .cycle()
            .take(16)
            .enumerate()
            .map(|(index, (root, quality))| chord(index as f64 * 2.0, *root, quality))
            .collect();
        let key = estimate(&empty_cqt(), &chords, &[]);

        assert_eq!((key.tonic, key.mode.as_str()), (9, "minor"));
    }

    #[test]
    fn an_e_minor_rock_progression_is_not_its_relative_major() {
        let chords: Vec<Chord> = [
            (4, "min"),
            (0, "maj"),
            (7, "maj"),
            (2, "maj"),
            (9, "min"),
            (0, "maj"),
            (2, "maj"),
            (11, "maj"),
        ]
        .iter()
        .cycle()
        .take(24)
        .enumerate()
        .map(|(index, (root, quality))| chord(index as f64 * 2.0, *root, quality))
        .collect();
        let key = estimate(&empty_cqt(), &chords, &[]);

        assert_eq!((key.tonic, key.mode.as_str()), (4, "minor"));
    }

    #[test]
    fn cqt_bins_fold_onto_pitch_classes() {
        let mut frame = vec![0.0f32; BINS];

        frame[153] = 1.0;
        frame[154] = 1.0;

        assert_eq!(frame_chroma(&frame)[9], 2.0);
    }
}

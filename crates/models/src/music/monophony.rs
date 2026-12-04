use super::analysis::{round2, round3, NoteEvent};
use super::chords::Chord;
use super::notes::RawNote;

const ONSET_WINDOW: f64 = 0.05;
const STRONG_SHARE: f32 = 0.5;
const HARMONICS: [i32; 3] = [12, 19, 24];
const VOCAL_MINIMUM_SECONDS: f64 = 0.1;
const MIN_ROOT_NOTES: usize = 4;

pub fn bass_line(notes: &[RawNote], chords: &[Chord]) -> Vec<NoteEvent> {
    let picked: Vec<RawNote> = clusters(notes)
        .into_iter()
        .map(|cluster| {
            let strongest = cluster
                .iter()
                .map(|note| note.amplitude)
                .fold(0.0f32, f32::max);

            *cluster
                .iter()
                .filter(|note| note.amplitude >= STRONG_SHARE * strongest)
                .min_by_key(|note| note.pitch)
                .unwrap_or(&cluster[0])
        })
        .collect();
    let roots: Vec<RawNote> = picked
        .iter()
        .filter(|note| {
            chord_at(chords, 0.5 * (note.start + note.end)).and_then(|chord| chord.root)
                == Some(note.pitch % 12)
        })
        .copied()
        .collect();
    let register = median_pitch(if roots.len() >= MIN_ROOT_NOTES {
        &roots
    } else {
        &picked
    });
    let folded: Vec<RawNote> = picked
        .into_iter()
        .map(|mut note| {
            let mut pitch = i32::from(note.pitch);

            while pitch - register > 6 {
                pitch -= 12;
            }

            while register - pitch > 6 {
                pitch += 12;
            }

            note.pitch = pitch.clamp(0, 127) as u8;
            note
        })
        .collect();

    monophonic(folded, 0.0)
}

pub fn vocal_line(notes: &[RawNote]) -> Vec<NoteEvent> {
    let mut picked: Vec<RawNote> = clusters(notes)
        .into_iter()
        .map(|cluster| {
            let loudest = *cluster
                .iter()
                .max_by(|left, right| left.amplitude.total_cmp(&right.amplitude))
                .unwrap_or(&cluster[0]);

            cluster
                .iter()
                .filter(|note| note.amplitude >= STRONG_SHARE * loudest.amplitude)
                .filter(|note| {
                    HARMONICS.contains(&(i32::from(loudest.pitch) - i32::from(note.pitch)))
                })
                .min_by_key(|note| note.pitch)
                .copied()
                .unwrap_or(loudest)
        })
        .collect();

    for index in 1..picked.len().saturating_sub(1) {
        let (before, after) = (
            i32::from(picked[index - 1].pitch),
            i32::from(picked[index + 1].pitch),
        );
        let pitch = i32::from(picked[index].pitch);

        for shift in [-12, 12] {
            let candidate = pitch + shift;

            if (pitch - before).abs() > 9
                && (pitch - after).abs() > 9
                && (candidate - before).abs() <= 7
                && (candidate - after).abs() <= 7
            {
                picked[index].pitch = candidate.clamp(0, 127) as u8;
            }
        }
    }

    monophonic(picked, VOCAL_MINIMUM_SECONDS)
}

pub fn polyphonic(notes: &[RawNote]) -> Vec<NoteEvent> {
    let mut sorted = notes.to_vec();

    sorted.sort_by(|left, right| {
        left.start
            .total_cmp(&right.start)
            .then(left.pitch.cmp(&right.pitch))
    });

    sorted.iter().map(event).collect()
}

fn clusters(notes: &[RawNote]) -> Vec<Vec<RawNote>> {
    let mut sorted = notes.to_vec();

    sorted.sort_by(|left, right| {
        left.start
            .total_cmp(&right.start)
            .then(left.pitch.cmp(&right.pitch))
    });

    let mut clusters: Vec<Vec<RawNote>> = Vec::new();

    for note in sorted {
        match clusters.last_mut() {
            Some(cluster) if note.start - cluster[0].start <= ONSET_WINDOW => cluster.push(note),
            _ => clusters.push(vec![note]),
        }
    }

    clusters
}

fn monophonic(notes: Vec<RawNote>, minimum: f64) -> Vec<NoteEvent> {
    let mut line: Vec<RawNote> = Vec::with_capacity(notes.len());

    for (index, note) in notes.iter().enumerate() {
        let mut note = *note;

        if let Some(next) = notes.get(index + 1) {
            note.end = note.end.min(next.start);
        }

        if note.end - note.start >= minimum.max(1e-3) {
            line.push(note);
        }
    }

    line.iter().map(event).collect()
}

fn event(note: &RawNote) -> NoteEvent {
    NoteEvent {
        start: round3(note.start),
        end: round3(note.end),
        pitch: note.pitch,
        velocity: (127.0 * note.amplitude).round().clamp(1.0, 127.0) as u8,
        confidence: round2(note.amplitude),
    }
}

fn median_pitch(notes: &[RawNote]) -> i32 {
    let mut pitches: Vec<i32> = notes.iter().map(|note| i32::from(note.pitch)).collect();

    pitches.sort_unstable();
    pitches.get(pitches.len() / 2).copied().unwrap_or(40)
}

fn chord_at(chords: &[Chord], time: f64) -> Option<&Chord> {
    chords
        .iter()
        .find(|chord| chord.start <= time && time < chord.end)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn note(start: f64, end: f64, pitch: u8, amplitude: f32) -> RawNote {
        RawNote {
            start,
            end,
            pitch,
            amplitude,
        }
    }

    #[test]
    fn the_bass_keeps_one_low_note_per_onset_in_its_register() {
        let notes = [
            note(0.0, 0.5, 42, 0.8),
            note(0.01, 0.5, 66, 0.7),
            note(0.5, 1.0, 42, 0.8),
            note(1.0, 1.5, 66, 0.9),
            note(1.5, 2.0, 47, 0.8),
        ];
        let line = bass_line(&notes, &[]);

        assert_eq!(
            line.iter().map(|note| note.pitch).collect::<Vec<_>>(),
            vec![42, 42, 42, 47]
        );
    }

    #[test]
    fn a_voice_keeps_its_fundamental_and_loses_blips() {
        let notes = [
            note(0.0, 0.5, 69, 0.5),
            note(0.0, 0.5, 81, 0.8),
            note(0.5, 0.55, 70, 0.9),
            note(0.6, 1.0, 71, 0.7),
            note(1.0, 1.5, 85, 0.7),
            note(1.5, 2.0, 72, 0.7),
        ];
        let line = vocal_line(&notes);

        assert_eq!(
            line.iter().map(|note| note.pitch).collect::<Vec<_>>(),
            vec![69, 71, 73, 72]
        );
    }
}

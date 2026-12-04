use super::EngineEventKind;
use crate::traits::SplitEventKind;

pub(super) fn split_event(kind: EngineEventKind) -> (u16, SplitEventKind) {
    match kind {
        EngineEventKind::NoteOn {
            track,
            id,
            pitch,
            velocity,
            articulation,
            glide,
        } => (
            track,
            SplitEventKind::NoteOn {
                id,
                pitch,
                velocity,
                articulation,
                glide,
            },
        ),
        EngineEventKind::NoteOff { track, id, pitch } => {
            (track, SplitEventKind::NoteOff { id, pitch })
        }
        EngineEventKind::Control {
            track,
            controller,
            value,
        } => (track, SplitEventKind::Control { controller, value }),
        EngineEventKind::PitchBend { track, semitones } => {
            (track, SplitEventKind::PitchBend { semitones })
        }
        EngineEventKind::Midi {
            track,
            status,
            data1,
            data2,
        } => (
            track,
            SplitEventKind::Midi {
                status,
                data1,
                data2,
            },
        ),
    }
}

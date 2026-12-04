use vst3::Steinberg::Vst::Event_::EventTypes_::{kNoteOffEvent, kNoteOnEvent};
use vst3::Steinberg::Vst::{Event, Event__type0, IAudioProcessorTrait, NoteOffEvent, NoteOnEvent};

use super::{Worker, FLUSH_FRAMES};
use crate::realtime::HostCode;

pub(super) const ALL_SOUND_OFF: u8 = 120;
pub(super) const ALL_NOTES_OFF: u8 = 123;

const FREE: i32 = i32::MIN;

pub(super) struct HeldNotes {
    ids: [[i32; 128]; 16],
    count: usize,
}

impl HeldNotes {
    pub(super) fn new() -> Self {
        Self {
            ids: [[FREE; 128]; 16],
            count: 0,
        }
    }

    fn press(&mut self, channel: i16, key: i16, id: i32) {
        self.set(channel, key, id);
    }

    fn release(&mut self, channel: i16, key: i16) {
        self.set(channel, key, FREE);
    }

    fn set(&mut self, channel: i16, key: i16, id: i32) {
        let (Ok(channel), Ok(key)) = (usize::try_from(channel), usize::try_from(key)) else {
            return;
        };
        let Some(slot) = self.ids.get_mut(channel).and_then(|keys| keys.get_mut(key)) else {
            return;
        };

        self.count = self.count + usize::from(*slot == FREE && id != FREE)
            - usize::from(*slot != FREE && id == FREE);
        *slot = id;
    }

    fn of(&self, channel: Option<i16>) -> impl Iterator<Item = (i16, i16, i32)> + '_ {
        self.ids
            .iter()
            .enumerate()
            .filter(move |(index, _)| {
                channel.is_none_or(|channel| usize::try_from(channel) == Ok(*index))
            })
            .flat_map(|(index, keys)| {
                keys.iter()
                    .enumerate()
                    .filter(|(_, id)| **id != FREE)
                    .map(move |(key, id)| (index as i16, key as i16, *id))
            })
    }
}

impl Worker {
    pub(super) fn note(
        &mut self,
        offset: i32,
        on: bool,
        channel: i16,
        key: i16,
        velocity: f32,
        note_id: i32,
    ) {
        let event = if on {
            self.held.press(channel, key, note_id);

            Event {
                busIndex: 0,
                sampleOffset: offset,
                ppqPosition: 0.0,
                flags: 0,
                r#type: kNoteOnEvent as u16,
                __field0: Event__type0 {
                    noteOn: NoteOnEvent {
                        channel,
                        pitch: key,
                        tuning: 0.0,
                        velocity,
                        length: 0,
                        noteId: note_id,
                    },
                },
            }
        } else {
            self.held.release(channel, key);

            Event {
                busIndex: 0,
                sampleOffset: offset,
                ppqPosition: 0.0,
                flags: 0,
                r#type: kNoteOffEvent as u16,
                __field0: Event__type0 {
                    noteOff: NoteOffEvent {
                        channel,
                        pitch: key,
                        velocity,
                        noteId: note_id,
                        tuning: 0.0,
                    },
                },
            }
        };

        self.input_events.push(event);
    }

    pub(super) fn end_held_notes(&mut self, offset: i32, channel: Option<i16>) {
        let mut held = [(0i16, 0i16, 0i32); 64];

        while self.held.count > 0 {
            let mut taken = 0;

            for (slot, note) in held.iter_mut().zip(self.held.of(channel)) {
                *slot = note;
                taken += 1;
            }

            if taken == 0 {
                break;
            }

            for &(channel, key, id) in &held[..taken] {
                self.note(offset, false, channel, key, 0.0, id);
            }
        }
    }

    pub(super) fn release_held_notes(&mut self) {
        if self.held.count == 0 {
            return;
        }

        self.queue_params();
        self.output_changes.clear();
        self.input_events.clear();
        self.output_events.clear();
        self.end_held_notes(0, None);
        self.buffers.silence(FLUSH_FRAMES);
        self.buffers.clear_output_flags();

        let mut data = self.data(FLUSH_FRAMES, false);

        {
            let _plugin = HostCode::plugin();

            // SAFETY: every pointer in `data` lives through the call.
            unsafe {
                self.processor.process(&mut data);
            }
        }

        self.forward_output_changes();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn held_notes_follow_presses_and_releases_per_channel() {
        let mut held = HeldNotes::new();

        held.press(0, 60, 7);
        held.press(0, 60, 8);
        held.press(3, 64, -1);
        held.press(0, 200, 9);
        held.release(0, 62);

        assert_eq!(held.count, 2);
        assert_eq!(held.of(Some(0)).collect::<Vec<_>>(), vec![(0, 60, 8)]);
        assert_eq!(held.of(None).count(), 2);

        held.release(0, 60);
        held.release(3, 64);

        assert_eq!((held.count, held.of(None).count()), (0, 0));
    }
}

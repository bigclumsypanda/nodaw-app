use crate::engine::graph::{EngineInner, INTERNAL_BLOCK_FRAMES};
use crate::engine::stems::StemSink;
use crate::engine::Engine;
use crate::plan::Articulation;
use crate::traits::SplitEventKind;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct PreviewNote {
    pub track: u16,
    pub id: u64,
    pub pitch: u8,
    pub velocity: u8,
    pub on: bool,
}

impl Engine {
    pub fn preview_note(&mut self, note: PreviewNote) {
        let Some(track) = self.inner.tracks.get_mut(note.track as usize) else {
            return;
        };

        if note.on {
            track.instrument.handle_event(SplitEventKind::NoteOn {
                id: note.id,
                pitch: note.pitch,
                velocity: note.velocity,
                articulation: Articulation::Normal,
                glide: false,
            });
        } else {
            track.instrument.handle_event(SplitEventKind::NoteOff {
                id: note.id,
                pitch: note.pitch,
            });
        }
    }

    pub fn process_held(&mut self, output: &mut [f32]) {
        debug_assert_eq!(output.len() % 2, 0);

        for chunk in output.chunks_mut(INTERNAL_BLOCK_FRAMES * 2) {
            let frame = self.inner.frame;

            hold(&mut self.inner, |inner| {
                inner.render_block(chunk, &mut self.diagnostics, None::<&mut dyn StemSink>)
            });
            self.finish_output(chunk, frame);
        }
    }
}

fn hold(inner: &mut EngineInner, render: impl FnOnce(&mut EngineInner)) {
    inner.hold_transport = true;
    set_held(inner, true);
    render(inner);
    set_held(inner, false);
    inner.hold_transport = false;
}

fn set_held(inner: &mut EngineInner, held: bool) {
    for track in &mut inner.tracks {
        track.instrument.set_held(held);
    }
}

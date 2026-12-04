use std::os::raw::c_int;

use crate::plan::Articulation;
use crate::traits::{Instrument, SplitEvent, SplitEventKind};

use super::note_routing::NoteRouting;
use super::sfizz::{SfizzInstrument, BLOCK_FRAMES};

pub struct LayeredSfizz {
    layers: Vec<SfizzInstrument>,
    routing: NoteRouting,
}

impl LayeredSfizz {
    pub fn new(layers: Vec<SfizzInstrument>) -> Self {
        Self {
            layers,
            routing: NoteRouting::default(),
        }
    }

    fn layer_of(&self, articulation: Articulation) -> usize {
        match articulation {
            Articulation::Custom(index) | Articulation::Reversed { layer: index, .. }
                if (index as usize) < self.layers.len() =>
            {
                index as usize
            }
            _ => 0,
        }
    }

    fn dispatch(&mut self, event: SplitEventKind, delay: c_int) {
        match event {
            SplitEventKind::NoteOn {
                id, articulation, ..
            } => {
                let layer = self.layer_of(articulation);

                self.routing.insert(id, layer as u8);

                match (articulation, event) {
                    (
                        Articulation::Reversed { align_frames, .. },
                        SplitEventKind::NoteOn {
                            pitch, velocity, ..
                        },
                    ) => self.layers[layer].note_on_aligned(delay, pitch, velocity, align_frames),
                    _ => self.layers[layer].send(event, delay),
                }
            }
            SplitEventKind::NoteOff { id, .. } => match self.routing.take(id) {
                Some(layer) => self.layers[layer as usize].send(event, delay),
                None => self.broadcast(event, delay),
            },
            SplitEventKind::Control { .. } | SplitEventKind::PitchBend { .. } => {
                self.broadcast(event, delay);
            }
            SplitEventKind::Midi { .. } => {}
        }
    }

    fn broadcast(&mut self, event: SplitEventKind, delay: c_int) {
        for layer in &mut self.layers {
            layer.send(event, delay);
        }
    }
}

impl Instrument for LayeredSfizz {
    fn render(&mut self, events: &[SplitEvent], out: &mut [f32], _sample_rate: f32) {
        let mut left = [0.0f32; BLOCK_FRAMES as usize];
        let mut right = [0.0f32; BLOCK_FRAMES as usize];
        let mut events = events.iter().peekable();
        let mut offset = 0;

        for chunk in out.chunks_mut(BLOCK_FRAMES as usize * 2) {
            let frames = chunk.len() / 2;

            if frames == 0 {
                break;
            }

            while let Some(event) = events.peek() {
                if event.frame >= offset + frames {
                    break;
                }

                self.dispatch(event.kind, event.frame.saturating_sub(offset) as c_int);
                events.next();
            }

            chunk.fill(0.0);

            for layer in &mut self.layers {
                layer.render_planes(&mut left, &mut right, frames);

                for (index, frame) in chunk.chunks_exact_mut(2).enumerate() {
                    frame[0] += left[index];
                    frame[1] += right[index];
                }
            }

            offset += frames;
        }
    }

    fn handle_event(&mut self, event: SplitEventKind) {
        self.dispatch(event, 0);
    }

    fn reset(&mut self) {
        self.routing.clear();

        for layer in &mut self.layers {
            layer.reset();
        }
    }

    fn is_active(&self) -> bool {
        self.layers.iter().any(Instrument::is_active)
    }
}

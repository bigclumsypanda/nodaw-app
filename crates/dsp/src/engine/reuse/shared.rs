use std::cell::UnsafeCell;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

use crate::engine::graph::INTERNAL_BLOCK_FRAMES;
use crate::traits::{Instrument, ParamId, SplitEvent, SplitEventKind};

const HELD_NOTES: usize = 256;

static NEXT_TOKEN: AtomicU64 = AtomicU64::new(1);

struct HeldNote {
    id: u64,
    pitch: u8,
    confirmed: bool,
}

struct CellState {
    instrument: Box<dyn Instrument>,
    held: Vec<HeldNote>,
    chasing: bool,
    mirror: Vec<f32>,
    mirror_frames: usize,
    mirror_seq: u64,
}

impl CellState {
    fn note_on(&mut self, id: u64, pitch: u8) {
        if let Some(note) = self.held.iter_mut().find(|note| note.id == id) {
            note.pitch = pitch;
            note.confirmed = true;

            return;
        }

        if self.held.len() < HELD_NOTES {
            self.held.push(HeldNote {
                id,
                pitch,
                confirmed: true,
            });
        }
    }

    fn note_off(&mut self, id: u64) {
        if let Some(position) = self.held.iter().position(|note| note.id == id) {
            self.held.swap_remove(position);
        }
    }

    fn track(&mut self, event: &SplitEventKind) {
        match *event {
            SplitEventKind::NoteOn { id, pitch, .. } => self.note_on(id, pitch),
            SplitEventKind::NoteOff { id, .. } => self.note_off(id),
            SplitEventKind::Control { .. }
            | SplitEventKind::PitchBend { .. }
            | SplitEventKind::Midi { .. } => {}
        }
    }

    fn finish_chase(&mut self) {
        if !self.chasing {
            return;
        }

        self.chasing = false;

        let mut index = 0;

        while index < self.held.len() {
            if self.held[index].confirmed {
                index += 1;
                continue;
            }

            let note = self.held.swap_remove(index);

            self.instrument.handle_event(SplitEventKind::NoteOff {
                id: note.id,
                pitch: note.pitch,
            });
        }
    }
}

pub(super) struct SharedCell {
    state: UnsafeCell<CellState>,
    owner: AtomicU64,
    latency: u32,
    substitutes: Option<&'static str>,
}

// SAFETY: the state is reached only through `SharedInstrument` methods the
// engine calls on its audio thread (one at a time); the control thread only
// creates the cell (before anything else sees it), clones the `Arc` and reads
// the immutable fields. The last `Arc` may drop the cell on any thread, when
// no proxy is left to use it.
unsafe impl Sync for SharedCell {}

impl SharedCell {
    pub(super) fn new(instrument: Box<dyn Instrument>) -> Self {
        Self {
            latency: instrument.latency_frames(),
            substitutes: instrument.substitutes_for(),
            state: UnsafeCell::new(CellState {
                instrument,
                held: Vec::with_capacity(HELD_NOTES),
                chasing: false,
                mirror: vec![0.0; INTERNAL_BLOCK_FRAMES * 2],
                mirror_frames: 0,
                mirror_seq: 0,
            }),
            owner: AtomicU64::new(0),
        }
    }
}

pub struct SharedInstrument {
    cell: Arc<SharedCell>,
    token: u64,
    owned: bool,
    tempo: Option<f64>,
    mirror_seen: u64,
}

impl SharedInstrument {
    pub(super) fn owning(cell: Arc<SharedCell>) -> Self {
        let token = NEXT_TOKEN.fetch_add(1, Ordering::Relaxed);

        cell.owner.store(token, Ordering::Release);

        Self {
            cell,
            token,
            owned: true,
            tempo: None,
            mirror_seen: 0,
        }
    }

    pub(super) fn adopting(cell: Arc<SharedCell>) -> Self {
        Self {
            cell,
            token: NEXT_TOKEN.fetch_add(1, Ordering::Relaxed),
            owned: false,
            tempo: None,
            mirror_seen: 0,
        }
    }

    fn is_owner(&self) -> bool {
        self.cell.owner.load(Ordering::Acquire) == self.token
    }

    #[allow(clippy::mut_from_ref)]
    fn state(&self) -> &mut CellState {
        // SAFETY: see `SharedCell`; called only from the audio-thread methods.
        unsafe { &mut *self.cell.state.get() }
    }

    fn take_over(&mut self) -> bool {
        if self.is_owner() {
            return true;
        }

        if self.owned {
            return false;
        }

        self.owned = true;
        self.cell.owner.store(self.token, Ordering::Release);

        let state = self.state();

        state.chasing = true;

        for note in &mut state.held {
            note.confirmed = false;
        }

        self.apply_tempo();

        true
    }

    fn apply_tempo(&mut self) {
        if let Some(bpm) = self.tempo.take() {
            self.state().instrument.set_tempo(bpm);
        }
    }

    fn mirror_into(&mut self, out: &mut [f32]) {
        let state = self.state();
        let frames = out.len() / 2;

        if state.mirror_seq == self.mirror_seen || state.mirror_frames != frames {
            out.fill(0.0);

            return;
        }

        let seq = state.mirror_seq;

        out.copy_from_slice(&state.mirror[..frames * 2]);
        self.mirror_seen = seq;
    }
}

impl Instrument for SharedInstrument {
    fn render(&mut self, events: &[SplitEvent], out: &mut [f32], sample_rate: f32) {
        if !self.take_over() {
            self.mirror_into(out);

            return;
        }

        self.apply_tempo();

        let state = self.state();

        state.finish_chase();

        for event in events {
            state.track(&event.kind);
        }

        state.instrument.render(events, out, sample_rate);

        let frames = (out.len() / 2).min(INTERNAL_BLOCK_FRAMES);

        state.mirror[..frames * 2].copy_from_slice(&out[..frames * 2]);
        state.mirror_frames = frames;
        state.mirror_seq = state.mirror_seq.wrapping_add(1);
    }

    fn handle_event(&mut self, event: SplitEventKind) {
        if !self.take_over() {
            return;
        }

        let state = self.state();

        if let SplitEventKind::NoteOn { id, .. } = event {
            let chased = state.chasing;

            if let Some(note) = state.held.iter_mut().find(|note| chased && note.id == id) {
                note.confirmed = true;

                return;
            }
        }

        state.track(&event);
        state.instrument.handle_event(event);
    }

    fn set_param_curve(&mut self, param: ParamId, curve: &[f32]) {
        if self.is_owner() {
            self.state().instrument.set_param_curve(param, curve);
        }
    }

    fn reset(&mut self) {
        self.seek(0);
    }

    fn seek(&mut self, frame: u64) {
        if !self.owned {
            self.take_over();

            return;
        }

        if !self.is_owner() {
            return;
        }

        self.apply_tempo();

        let state = self.state();

        state.held.clear();
        state.chasing = false;
        state.instrument.seek(frame);
    }

    fn set_tempo(&mut self, bpm: f64) {
        self.tempo = Some(bpm);
    }

    fn latency_frames(&self) -> u32 {
        self.cell.latency
    }

    fn is_active(&self) -> bool {
        self.is_owner() && self.state().instrument.is_active()
    }

    fn substitutes_for(&self) -> Option<&'static str> {
        self.cell.substitutes
    }
}

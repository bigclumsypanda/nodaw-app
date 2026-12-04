use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Duration;

use nodaw_dsp::engine::INTERNAL_BLOCK_FRAMES;
use nodaw_plugin_ipc::ring::{
    BlockRequest, Published, RingEvent, RingProducer, MAX_BLOCK, MAX_EVENTS, SLOTS,
};

use super::notes::NoteTable;
use super::settle::{self, Settle};
use super::tempo::TempoTrack;

pub const LATENCY_FRAMES: usize = INTERNAL_BLOCK_FRAMES;

const MAX_LIVE_LATENCY: usize = 9_216;

const FIFO_FRAMES: usize = MAX_LIVE_LATENCY + MAX_BLOCK;

const OUTSTANDING: usize = SLOTS / 2;

const LIVE_GRAIN: usize = 128;

static LIVE_LATENCY: AtomicUsize = AtomicUsize::new(LATENCY_FRAMES);

pub fn note_callback_frames(frames: usize) {
    let wanted = frames
        .div_ceil(LIVE_GRAIN)
        .saturating_mul(LIVE_GRAIN)
        .clamp(LATENCY_FRAMES, MAX_LIVE_LATENCY);

    LIVE_LATENCY.fetch_max(wanted, Ordering::Relaxed);
}

fn live_latency() -> usize {
    LIVE_LATENCY.load(Ordering::Relaxed)
}

#[derive(Clone, Copy, Default)]
struct Outstanding {
    seq: u32,
    frames: usize,
    sent: bool,
}

const QUEUE: usize = 4_096;

const OFFLINE_SLICE: Duration = Duration::from_millis(50);
const REUSABLE_KEYS: std::ops::RangeInclusive<i16> = 36..=96;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mode {
    Live,
    Offline,
}

#[derive(Default)]
pub struct Health {
    pub misses: AtomicU64,
    pub blocks: AtomicU64,
    pub crashed: AtomicBool,
    pub alive: AtomicBool,
    pub overflows: AtomicU64,
    pub dropped_notes: AtomicU64,
    pub resyncs: AtomicU64,
    pub loading: AtomicBool,
    pub settling: AtomicBool,
    pub started_while_settling: AtomicBool,
    pub ready: AtomicBool,
    pub progress: AtomicBool,
    pub abandoned: AtomicBool,
    pub tainted: AtomicBool,
    pub controllers: AtomicBool,
    pub pipeline: AtomicU32,
}

#[derive(Clone, Copy, Debug)]
pub enum Incoming {
    NoteOn {
        id: u64,
        key: i16,
        velocity: f64,
        channel: i16,
    },
    NoteOff {
        id: u64,
    },
    Param {
        id: u32,
        value: f64,
    },
    Midi {
        bytes: [u8; 3],
    },
}

pub struct Stream {
    ring: RingProducer,
    mode: Mode,
    health: Arc<Health>,
    seq: u32,
    position: u64,
    latency: usize,
    outstanding: [Outstanding; OUTSTANDING],
    oldest: usize,
    waiting: usize,
    fifo: Box<[[f32; 2]; FIFO_FRAMES]>,
    read: usize,
    filled: usize,
    left: Box<[f32; MAX_BLOCK]>,
    right: Box<[f32; MAX_BLOCK]>,
    queue: Vec<RingEvent>,
    notes: NoteTable,
    chasing: bool,
    resync: bool,
    mirror: Box<[f32; MAX_BLOCK * 2]>,
    mirror_frames: usize,
    mirror_seq: u64,
    settle: Option<Settle>,
}

impl Stream {
    pub fn new(ring: RingProducer, mode: Mode, health: Arc<Health>) -> Self {
        let latency = match mode {
            Mode::Live => live_latency(),
            Mode::Offline => LATENCY_FRAMES,
        };

        health.pipeline.store(latency as u32, Ordering::Release);

        Self {
            ring,
            mode,
            health,
            seq: 0,
            position: 0,
            latency,
            outstanding: [Outstanding::default(); OUTSTANDING],
            oldest: 0,
            waiting: 0,
            fifo: vec![[0.0; 2]; FIFO_FRAMES]
                .into_boxed_slice()
                .try_into()
                .expect("fifo size"),
            read: 0,
            filled: latency,
            left: Box::new([0.0; MAX_BLOCK]),
            right: Box::new([0.0; MAX_BLOCK]),
            queue: Vec::with_capacity(QUEUE),
            notes: NoteTable::new(),
            chasing: false,
            resync: false,
            mirror: Box::new([0.0; MAX_BLOCK * 2]),
            mirror_frames: 0,
            mirror_seq: 0,
            settle: None,
        }
    }

    pub fn settle_first(&mut self, settle: Settle) {
        self.settle = Some(settle);
    }

    pub fn take_over(&mut self, frame: u64) {
        self.position = frame;
        self.notes.unconfirm_all();
        self.chasing = true;
    }

    pub fn position(&self) -> u64 {
        self.position
    }

    pub fn seek(&mut self, frame: u64) {
        if !self.health.crashed.load(Ordering::Relaxed) {
            self.ring.request_reset();
        }

        self.position = frame;
        self.oldest = 0;
        self.waiting = 0;
        self.read = 0;
        self.filled = self.latency;
        self.fifo[..self.latency]
            .iter_mut()
            .for_each(|frame| *frame = [0.0; 2]);
        self.queue.clear();
        self.notes.clear();
        self.chasing = false;
        self.resync = false;
    }

    fn note_state(&self, event: &Incoming) {
        let tainted = match *event {
            Incoming::NoteOn { key, channel, .. } => channel != 0 || !REUSABLE_KEYS.contains(&key),
            Incoming::Midi { bytes } => {
                let controller = bytes[0] == 0xb0 || bytes[0] == 0xe0;

                if controller {
                    self.health.controllers.store(true, Ordering::Relaxed);
                }

                !controller
            }
            Incoming::NoteOff { .. } | Incoming::Param { .. } => false,
        };

        if tainted {
            self.health.tainted.store(true, Ordering::Relaxed);
        }
    }

    pub fn neutralize(&mut self) {
        for bytes in [
            [0xb0, 121, 0],
            [0xb0, 64, 0],
            [0xb0, 123, 0],
            [0xe0, 0x00, 0x40],
        ] {
            self.enqueue(RingEvent::midi(0, bytes));
        }
    }

    pub fn begin_block(&mut self) {
        if !self.chasing {
            return;
        }

        self.chasing = false;

        let Self {
            notes,
            queue,
            resync,
            health,
            ..
        } = self;

        notes.release_unconfirmed(|held| enqueue(queue, resync, health, note_off(0, &held)));
    }

    pub fn push(&mut self, offset: usize, event: Incoming) {
        let offset = offset as u32;

        if self.mode == Mode::Offline {
            self.note_state(&event);
        }

        match event {
            Incoming::NoteOn { id, .. } if self.chasing && self.notes.confirm(id) => {}
            Incoming::NoteOn {
                id,
                key,
                velocity,
                channel,
            } => match self.notes.start(id, key, velocity, channel) {
                Some(clap) => {
                    if self.health.settling.load(Ordering::Relaxed) {
                        self.health
                            .started_while_settling
                            .store(true, Ordering::Relaxed);
                    }

                    self.enqueue(RingEvent {
                        channel,
                        ..RingEvent::note_on(offset, clap, key, velocity)
                    });
                }
                None => {
                    self.health.dropped_notes.fetch_add(1, Ordering::Relaxed);
                }
            },
            Incoming::NoteOff { id } => {
                if let Some(held) = self.notes.end(id) {
                    self.enqueue(note_off(offset, &held));
                }
            }
            Incoming::Param { id, value } => self.enqueue(RingEvent::param(offset, id, value)),
            Incoming::Midi { bytes } => self.enqueue(RingEvent::midi(offset, bytes)),
        }
    }

    fn enqueue(&mut self, event: RingEvent) {
        enqueue(&mut self.queue, &mut self.resync, &self.health, event);
    }

    pub fn holds_notes(&self) -> bool {
        !self.notes.held().is_empty()
    }

    pub fn take_resync(&mut self) -> bool {
        std::mem::take(&mut self.resync)
    }

    pub fn resync(&mut self, params: impl Iterator<Item = (u32, f64)>) {
        self.health.resyncs.fetch_add(1, Ordering::Relaxed);
        self.ring.request_reset();
        self.queue.clear();

        while let Some(block) = self.take_oldest() {
            self.push_silence(block.frames);
        }

        for index in 0..self.notes.held().len() {
            let held = self.notes.held()[index];

            self.enqueue(RingEvent {
                channel: held.channel,
                ..RingEvent::note_on(0, held.clap, held.key, held.velocity)
            });
        }

        for (id, value) in params {
            self.enqueue(RingEvent::param(0, id, value));
        }

        self.resync = false;
    }

    pub fn process(
        &mut self,
        frames: usize,
        transport: (&TempoTrack, bool),
        input: Option<&[f32]>,
        out: &mut [f32],
    ) {
        let frames = frames.min(MAX_BLOCK);

        if let Some(settle) = self.settle.take() {
            if !self.health.crashed.load(Ordering::Relaxed) {
                settle::offline(
                    &mut self.ring,
                    &mut self.seq,
                    self.position,
                    settle,
                    &self.health,
                );
            }

            if nodaw_dsp::offline::cancel_requested() {
                self.health.abandoned.store(true, Ordering::Relaxed);
            }
        }

        self.follow_device();

        if self.waiting == OUTSTANDING {
            if let Some(block) = self.take_oldest() {
                self.collect(block);
            }
        }

        self.publish(frames, transport, input);

        while self.filled < frames {
            let Some(block) = self.take_oldest() else {
                break;
            };

            self.collect(block);
        }

        self.pop(frames, out);
        self.mirror[..frames * 2].copy_from_slice(&out[..frames * 2]);
        self.mirror_frames = frames;
        self.mirror_seq += 1;
        self.position += frames as u64;
        self.health.blocks.fetch_add(1, Ordering::Relaxed);
    }

    pub fn mirror_into(&self, out: &mut [f32], seen: &mut u64) -> bool {
        let frames = out.len() / 2;

        if self.mirror_seq == *seen || self.mirror_frames != frames {
            return false;
        }

        *seen = self.mirror_seq;
        out.copy_from_slice(&self.mirror[..frames * 2]);

        true
    }

    fn follow_device(&mut self) {
        if self.mode != Mode::Live {
            return;
        }

        let wanted = live_latency();

        if wanted <= self.latency {
            return;
        }

        let more = wanted - self.latency;

        for _ in 0..more {
            self.read = (self.read + FIFO_FRAMES - 1) % FIFO_FRAMES;
            self.fifo[self.read] = [0.0; 2];
            self.filled += 1;
        }

        self.latency = wanted;
        self.health
            .pipeline
            .store(self.latency as u32, Ordering::Release);
    }

    fn take_oldest(&mut self) -> Option<Outstanding> {
        if self.waiting == 0 {
            return None;
        }

        let block = self.outstanding[self.oldest];

        self.oldest = (self.oldest + 1) % OUTSTANDING;
        self.waiting -= 1;

        Some(block)
    }

    fn remember(&mut self, block: Outstanding) {
        self.outstanding[(self.oldest + self.waiting) % OUTSTANDING] = block;
        self.waiting += 1;
    }

    fn collect(&mut self, block: Outstanding) {
        if !block.sent {
            self.push_silence(block.frames);

            return;
        }

        let Outstanding { seq, frames, .. } = block;
        let answered = match self.mode {
            Mode::Live => {
                self.ring
                    .collect(seq, &mut self.left[..frames], &mut self.right[..frames])
            }
            Mode::Offline => self.wait_offline(seq, frames),
        };

        if !answered {
            self.left[..frames].fill(0.0);
            self.right[..frames].fill(0.0);
            self.health.misses.fetch_add(1, Ordering::Relaxed);
            self.check_alive();

            if self.mode == Mode::Offline {
                self.health.abandoned.store(true, Ordering::Relaxed);
            }
        }

        for frame in 0..frames {
            let index = (self.read + self.filled) % FIFO_FRAMES;

            self.fifo[index] = [self.left[frame], self.right[frame]];
            self.filled += 1;
        }
    }

    fn wait_offline(&mut self, seq: u32, frames: usize) -> bool {
        loop {
            if self.ring.wait_collect(
                seq,
                &mut self.left[..frames],
                &mut self.right[..frames],
                Some(OFFLINE_SLICE),
            ) {
                return true;
            }

            if !self.health.alive.load(Ordering::Acquire) || nodaw_dsp::offline::cancel_requested()
            {
                return false;
            }
        }
    }

    fn check_alive(&self) {
        if !self.health.alive.load(Ordering::Acquire) {
            self.health.crashed.store(true, Ordering::Relaxed);
        }
    }

    fn publish(&mut self, frames: usize, transport: (&TempoTrack, bool), input: Option<&[f32]>) {
        if self.health.crashed.load(Ordering::Relaxed) {
            self.queue.clear();

            return;
        }

        if let Some(input) = input {
            for frame in 0..frames {
                self.left[frame] = input[frame * 2];
                self.right[frame] = input[frame * 2 + 1];
            }
        }

        let count = self.queue.len().min(MAX_EVENTS);
        let request = BlockRequest {
            seq: self.seq,
            position: self.position,
            frames,
            transport: transport.0.transport(self.position, transport.1),
            events: &self.queue[..count],
            input: input.map(|_| (&self.left[..frames], &self.right[..frames])),
        };

        if self.ring.publish(&request) == Published::Sent {
            self.queue.drain(..count);
            self.remember(Outstanding {
                seq: self.seq,
                frames,
                sent: true,
            });
            self.seq = self.seq.wrapping_add(1);
        } else {
            self.remember(Outstanding {
                seq: self.seq,
                frames,
                sent: false,
            });
            self.health.misses.fetch_add(1, Ordering::Relaxed);
            self.check_alive();
        }

        self.queue.iter_mut().for_each(|event| event.offset = 0);
    }

    fn push_silence(&mut self, frames: usize) {
        for _ in 0..frames {
            let index = (self.read + self.filled) % FIFO_FRAMES;

            self.fifo[index] = [0.0; 2];
            self.filled += 1;
        }
    }

    fn pop(&mut self, frames: usize, out: &mut [f32]) {
        for frame in 0..frames {
            let [left, right] = if self.filled > 0 {
                self.fifo[self.read]
            } else {
                [0.0; 2]
            };

            out[frame * 2] = left;
            out[frame * 2 + 1] = right;

            if self.filled > 0 {
                self.read = (self.read + 1) % FIFO_FRAMES;
                self.filled -= 1;
            }
        }
    }
}

fn note_off(offset: u32, held: &super::notes::Held) -> RingEvent {
    RingEvent {
        channel: held.channel,
        ..RingEvent::note_off(offset, held.clap, held.key)
    }
}

fn enqueue(queue: &mut Vec<RingEvent>, resync: &mut bool, health: &Health, event: RingEvent) {
    if queue.len() < QUEUE {
        queue.push(event);

        return;
    }

    if !*resync {
        health.overflows.fetch_add(1, Ordering::Relaxed);
    }

    *resync = true;
}

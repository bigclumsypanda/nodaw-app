use std::sync::atomic::Ordering;
use std::sync::Arc;

use nodaw_dsp::plan::{Articulation, AutomationParam, TempoMap};
use nodaw_dsp::traits::{Effect, Instrument, SplitEvent, SplitEventKind};

use super::instance::{Instance, TAIL_INFINITE, TAIL_UNKNOWN};
use super::stream::{Incoming, Mode, Stream};
use super::tempo::TempoTrack;

const DEFAULT_TAIL_FRAMES: u64 = 48_000;
const LONG_TAIL_FRAMES: u64 = 48_000 * 10;
const PENDING_EVENTS: usize = 4_096;

fn incoming(event: &SplitEventKind, channels: &[u8]) -> Incoming {
    match *event {
        SplitEventKind::NoteOn {
            id,
            pitch,
            velocity,
            articulation,
            ..
        } => Incoming::NoteOn {
            id,
            key: i16::from(pitch),
            velocity: f64::from(velocity) / 127.0,
            channel: match articulation {
                Articulation::Custom(layer) | Articulation::Reversed { layer, .. } => {
                    i16::from(channels.get(usize::from(layer)).copied().unwrap_or(0))
                }
                _ => 0,
            },
        },
        SplitEventKind::NoteOff { id, .. } => Incoming::NoteOff { id },
        SplitEventKind::Control { controller, value } => Incoming::Midi {
            bytes: [0xb0, controller.min(127), value.min(127)],
        },
        SplitEventKind::PitchBend { semitones } => {
            let value =
                (8_192.0 + f64::from(semitones.clamp(-2.0, 2.0)) / 2.0 * 8_191.0).round() as u16;

            Incoming::Midi {
                bytes: [0xe0, (value & 0x7f) as u8, (value >> 7) as u8],
            }
        }
        SplitEventKind::Midi {
            status,
            data1,
            data2,
        } => Incoming::Midi {
            bytes: [status, data1, data2],
        },
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Ownership {
    Owner,
    TookOver,
    Superseded,
}

struct Proxy {
    instance: Arc<Instance>,
    token: u64,
    desired: Vec<(u32, f64)>,
    gain: f32,
    tempo: TempoTrack,
    playing: bool,
    latency: u32,
    pipeline: u32,
    owned: bool,
    missed: bool,
    pending: Vec<Incoming>,
    pending_overflow: bool,
    pending_seek: Option<u64>,
    mirror_seen: u64,
    channels: Vec<u8>,
}

impl Proxy {
    fn new(
        instance: Arc<Instance>,
        token: u64,
        desired: Vec<(u32, f64)>,
        gain_db: f32,
        channels: Vec<u8>,
    ) -> Self {
        Self {
            latency: instance.latency.load(Ordering::Acquire),
            pipeline: instance.health.pipeline.load(Ordering::Acquire),
            instance,
            token,
            desired,
            gain: nodaw_dsp::dsp::gain_from_db(gain_db),
            tempo: TempoTrack::default(),
            playing: true,
            owned: false,
            missed: false,
            pending: Vec::with_capacity(PENDING_EVENTS),
            pending_overflow: false,
            pending_seek: None,
            mirror_seen: 0,
            channels,
        }
    }

    fn ownership(&mut self, stream: &mut Stream, frame: Option<u64>) -> Ownership {
        let frame = frame.or(self.pending_seek.take());

        if self.instance.owner.load(Ordering::Acquire) == self.token {
            if let Some(frame) = frame {
                stream.seek(frame);
            }

            return Ownership::Owner;
        }

        if self.owned {
            return Ownership::Superseded;
        }

        self.owned = true;
        self.instance.owner.store(self.token, Ordering::Release);

        if let Some(frame) = frame {
            stream.take_over(frame);
        }

        self.send_changed_params(stream);

        Ownership::TookOver
    }

    // Bounded queue full: drop the whole batch and reset voices, never replay a NoteOn whose NoteOff may be lost.
    fn retain_event(&mut self, event: Incoming) {
        if self.pending_overflow {
            return;
        }

        if self.pending.len() == PENDING_EVENTS {
            self.pending.clear();
            self.pending_overflow = true;
            self.instance
                .health
                .overflows
                .fetch_add(1, Ordering::Relaxed);

            return;
        }

        self.pending.push(event);
    }

    fn replay_pending(&mut self, stream: &mut Stream) {
        if std::mem::take(&mut self.pending_overflow) {
            let position = stream.position();
            stream.seek(position);
            stream.resync(self.instance.params.iter());
            self.missed = false;
        }

        for event in self.pending.drain(..) {
            stream.push(0, event);
        }
    }

    fn send_changed_params(&self, stream: &mut Stream) {
        for (id, value) in &self.desired {
            // Never send an id the plugin did not list: some plugins (Surge XT) abort on an unknown parameter.
            match self.instance.params.get(*id) {
                None => continue,
                Some(current) if current == *value => continue,
                Some(_) => {}
            }

            self.instance.params.set(*id, *value);
            stream.push(
                0,
                Incoming::Param {
                    id: *id,
                    value: *value,
                },
            );
        }
    }

    fn prepare_block(&mut self, stream: &mut Stream) {
        stream.begin_block();

        let ready =
            self.instance.health.ready.swap(false, Ordering::AcqRel) && stream.holds_notes();

        if stream.take_resync() || std::mem::take(&mut self.missed) || ready {
            stream.resync(self.instance.params.iter());
        }
    }

    fn seek(&mut self, frame: u64) {
        self.pending.clear();
        self.pending_overflow = false;
        let instance = self.instance.clone();
        let Some(mut stream) = instance.audio.enter() else {
            self.missed = true;
            self.pending_seek = Some(frame);

            return;
        };

        self.ownership(&mut stream, Some(frame));
    }

    fn handle_event(&mut self, event: &SplitEventKind) {
        let instance = self.instance.clone();
        let Some(mut stream) = instance.audio.enter() else {
            self.missed = true;
            self.retain_event(incoming(event, &self.channels));

            return;
        };

        if self.ownership(&mut stream, None) != Ownership::Superseded {
            self.replay_pending(&mut stream);
            stream.push(0, incoming(event, &self.channels));
        }
    }

    fn render(
        &mut self,
        events: &[SplitEvent],
        automation: &mut Automation,
        input: Option<&[f32]>,
        out: &mut [f32],
    ) -> bool {
        let frames = out.len() / 2;
        let instance = self.instance.clone();
        let Some(mut stream) = instance.audio.enter() else {
            self.missed = true;
            self.instance.health.misses.fetch_add(1, Ordering::Relaxed);

            for event in events {
                self.retain_event(incoming(&event.kind, &self.channels));
            }

            return false;
        };

        if self.ownership(&mut stream, None) == Ownership::Superseded {
            let mirrored = stream.mirror_into(out, &mut self.mirror_seen);

            drop(stream);
            self.apply_gain(out);

            return mirrored;
        }

        self.replay_pending(&mut stream);
        self.prepare_block(&mut stream);

        for event in events {
            stream.push(event.frame, incoming(&event.kind, &self.channels));
        }

        automation.deliver(self, &mut stream);
        stream.process(frames, (&self.tempo, self.playing), input, out);
        drop(stream);
        self.apply_gain(out);

        true
    }

    fn apply_gain(&self, out: &mut [f32]) {
        if self.gain != 1.0 {
            out.iter_mut().for_each(|sample| *sample *= self.gain);
        }
    }

    fn latency_frames(&self) -> u32 {
        self.pipeline + self.latency
    }

    fn failure(&self) -> Option<&str> {
        (self.instance.mode == Mode::Offline && self.instance.crashed())
            .then_some(self.instance.crash_message.as_str())
    }

    fn needs_rebuild(&self) -> bool {
        self.instance.mode == Mode::Live
            && self.instance.owner.load(Ordering::Relaxed) == self.token
            && (self.instance.latency.load(Ordering::Relaxed) != self.latency
                || self.instance.health.pipeline.load(Ordering::Relaxed) != self.pipeline)
    }
}

pub struct ClapInstrument {
    proxy: Proxy,
    held: u32,
    idle: u64,
}

impl ClapInstrument {
    pub fn new(
        instance: Arc<Instance>,
        token: u64,
        desired: Vec<(u32, f64)>,
        gain_db: f32,
        channels: Vec<u8>,
    ) -> Self {
        Self {
            proxy: Proxy::new(instance, token, desired, gain_db, channels),
            held: 0,
            idle: u64::MAX,
        }
    }

    fn track(&mut self, event: &SplitEventKind) {
        match event {
            SplitEventKind::NoteOn { .. } => self.held += 1,
            SplitEventKind::NoteOff { .. } => {
                self.held = self.held.saturating_sub(1);

                if self.held == 0 {
                    self.idle = 0;
                }
            }
            _ => {}
        }
    }

    fn tail_frames(&self) -> u64 {
        match self.proxy.instance.tail.load(Ordering::Relaxed) {
            TAIL_UNKNOWN => DEFAULT_TAIL_FRAMES,
            TAIL_INFINITE => LONG_TAIL_FRAMES,
            frames => u64::from(frames).min(LONG_TAIL_FRAMES),
        }
    }
}

impl Instrument for ClapInstrument {
    fn render(&mut self, events: &[SplitEvent], out: &mut [f32], _sample_rate: f32) {
        out.fill(0.0);
        events.iter().for_each(|event| self.track(&event.kind));

        if !self
            .proxy
            .render(events, &mut Automation::default(), None, out)
        {
            out.fill(0.0);
        }

        if self.held == 0 {
            self.idle = self.idle.saturating_add((out.len() / 2) as u64);
        }
    }

    fn handle_event(&mut self, event: SplitEventKind) {
        self.track(&event);
        self.proxy.handle_event(&event);
    }

    fn reset(&mut self) {
        self.seek(0);
    }

    fn seek(&mut self, frame: u64) {
        self.held = 0;
        self.idle = u64::MAX;
        self.proxy.seek(frame);
    }

    fn set_tempo(&mut self, bpm: f64) {
        self.proxy.tempo = TempoTrack::constant(bpm);
    }

    fn set_tempo_map(&mut self, map: &TempoMap) {
        self.proxy.tempo = TempoTrack::from_map(map);
    }

    fn set_held(&mut self, held: bool) {
        self.proxy.playing = !held;
    }

    fn latency_frames(&self) -> u32 {
        self.proxy.latency_frames()
    }

    fn is_active(&self) -> bool {
        !self.proxy.instance.crashed()
            && (self.held > 0 || self.idle < self.tail_frames() + u64::from(self.latency_frames()))
    }

    fn failure(&self) -> Option<&str> {
        self.proxy.failure()
    }

    fn needs_rebuild(&self) -> bool {
        self.proxy.needs_rebuild()
    }
}

pub struct ClapEffect {
    proxy: Proxy,
    automation: Automation,
}

#[derive(Default)]
struct Automation {
    events: Vec<(usize, u32, f64)>,
    reset: bool,
}

impl Automation {
    const CAPACITY: usize = nodaw_dsp::engine::INTERNAL_BLOCK_FRAMES
        / nodaw_dsp::engine::mix::AUTOMATION_CONTROL_FRAMES as usize
        * nodaw_dsp::plan::validate::MAX_PLUGIN_PARAM_LANES;

    fn with_capacity() -> Self {
        Self {
            events: Vec::with_capacity(Self::CAPACITY),
            reset: false,
        }
    }

    fn push(&mut self, frame: usize, id: u32, value: f64) {
        // The plan's lane limit keeps this within the capacity; past it a value would allocate.
        debug_assert!(
            self.events.len() < Self::CAPACITY,
            "plugin automation beyond the plan's lane limit"
        );

        if self.events.len() < Self::CAPACITY {
            self.events.push((frame, id, value));
        }
    }

    fn deliver(&mut self, proxy: &Proxy, stream: &mut Stream) {
        if std::mem::take(&mut self.reset) {
            proxy.send_changed_params(stream);
        }

        for (frame, id, value) in self.events.drain(..) {
            match proxy.instance.params.get(id) {
                Some(current) if current != value => {
                    proxy.instance.params.set(id, value);
                    stream.push(frame, Incoming::Param { id, value });
                }
                _ => {}
            }
        }
    }
}

impl ClapEffect {
    pub fn new(
        instance: Arc<Instance>,
        token: u64,
        desired: Vec<(u32, f64)>,
        gain_db: f32,
    ) -> Self {
        Self {
            proxy: Proxy::new(instance, token, desired, gain_db, Vec::new()),
            automation: Automation::with_capacity(),
        }
    }
}

impl Effect for ClapEffect {
    fn render(&mut self, input: &[f32], output: &mut [f32], frames: usize, _sample_rate: f32) {
        let output = &mut output[..frames * 2];

        if self.proxy.instance.crashed()
            || !self.proxy.render(
                &[],
                &mut self.automation,
                Some(&input[..frames * 2]),
                output,
            )
        {
            output.copy_from_slice(&input[..frames * 2]);
        }
    }

    fn reset(&mut self) {
        self.seek(0);
    }

    fn seek(&mut self, frame: u64) {
        self.proxy.seek(frame);
    }

    fn enter(&mut self, frame: u64) {
        self.proxy.seek(frame);
    }

    fn wrap(&mut self, frame: u64) {
        self.proxy.seek(frame);
    }

    fn set_tempo(&mut self, bpm: f64) {
        self.proxy.tempo = TempoTrack::constant(bpm);
    }

    fn set_tempo_map(&mut self, map: &TempoMap) {
        self.proxy.tempo = TempoTrack::from_map(map);
    }

    fn automates_by_events(&self) -> bool {
        true
    }

    fn automate_at(&mut self, param: AutomationParam, value: f32, frame: usize) {
        if let AutomationParam::PluginParam { id } = param {
            self.automation.push(frame, id, f64::from(value));
        }
    }

    fn automation_reset(&mut self) {
        self.automation.events.clear();
        self.automation.reset = true;
    }

    fn latency_frames(&self) -> u32 {
        self.proxy.latency_frames()
    }

    fn failure(&self) -> Option<&str> {
        self.proxy.failure()
    }

    fn needs_rebuild(&self) -> bool {
        self.proxy.needs_rebuild()
    }
}

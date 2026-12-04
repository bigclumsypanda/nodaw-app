use std::ffi::CStr;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};

use clack_extensions::audio_ports::PluginAudioPorts;
use clack_extensions::latency::PluginLatency;
use clack_extensions::log::{HostLog, LogSeverity};
use clack_extensions::note_ports::PluginNotePorts;
use clack_extensions::params::{
    HostParams, ParamClearFlags, ParamRescanFlags, PluginAudioProcessorParams, PluginParams,
};
use clack_extensions::preset_discovery::prelude::*;
use clack_extensions::state::PluginState;
use clack_extensions::tail::{PluginTail, PluginTailImpl, TailLength};
use clack_plugin::events::event_types::{NoteExpressionType, ParamValueEvent};
use clack_plugin::events::spaces::CoreEventSpace;
use clack_plugin::prelude::*;

pub const TONE: &str = "org.nodaw.test.tone";
pub const GAIN: &str = "org.nodaw.test.gain";
pub const DELAY: &str = "org.nodaw.test.delay";
pub const CRASH: &str = "org.nodaw.test.crash";
pub const HANG: &str = "org.nodaw.test.hang";
pub const MIDI_TONE: &str = "org.nodaw.test.midi-tone";
pub const CALLBACKS: &str = "org.nodaw.test.callbacks";
pub const SLOW_LOADER: &str = "org.nodaw.test.slow-loader";
pub const OFFLINE_CRASH: &str = "org.nodaw.test.offline-crash";

pub const SLOW_LOAD_MS: u64 = 1_500;

pub const DELAY_FRAMES: usize = 64;

pub const PARAM_ID: u32 = 1;

fn level_cookie() -> clack_plugin::utils::Cookie {
    static MARK: u8 = 0;

    clack_plugin::utils::Cookie::from_raw(std::ptr::addr_of!(MARK).cast_mut().cast())
}
pub const COMMAND_ID: u32 = 2;
pub const ACTIVATIONS_ID: u32 = 3;
pub const POSITION_ID: u32 = 4;
pub const SAVE_FAILS_AT: f64 = 0.123;
pub const HANGS_AT: f64 = 0.321;
pub const CHANGED_LATENCY: u32 = 128;

pub fn state_bytes(level: f64, blob: &[u8]) -> Vec<u8> {
    let mut bytes = level.to_le_bytes().to_vec();

    bytes.extend_from_slice(&(blob.len() as u32).to_le_bytes());
    bytes.extend_from_slice(blob);
    bytes.extend_from_slice(&main_thread::checksum(blob).to_le_bytes());
    bytes
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Command {
    Restart = 1,
    Rescan = 2,
    Clear = 3,
    Flush = 4,
    Flood = 5,
    Log = 6,
    Fail = 7,
    Latency = 8,
    Dirty = 9,
}

impl Command {
    fn of(value: u32) -> Option<Self> {
        [
            Self::Restart,
            Self::Rescan,
            Self::Clear,
            Self::Flush,
            Self::Flood,
            Self::Log,
            Self::Fail,
            Self::Latency,
            Self::Dirty,
        ]
        .into_iter()
        .find(|command| *command as u32 == value)
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Behaviour {
    Tone,
    Gain,
    Delay,
    Crash,
    Hang,
    MidiTone,
    Callbacks,
    SlowLoader,
    OfflineCrash,
}

impl Behaviour {
    fn of(id: &CStr) -> Option<Self> {
        match id.to_str().ok()? {
            TONE => Some(Behaviour::Tone),
            GAIN => Some(Behaviour::Gain),
            DELAY => Some(Behaviour::Delay),
            CRASH => Some(Behaviour::Crash),
            HANG => Some(Behaviour::Hang),
            MIDI_TONE => Some(Behaviour::MidiTone),
            CALLBACKS => Some(Behaviour::Callbacks),
            SLOW_LOADER => Some(Behaviour::SlowLoader),
            OFFLINE_CRASH => Some(Behaviour::OfflineCrash),
            _ => None,
        }
    }

    fn is_instrument(self) -> bool {
        matches!(
            self,
            Behaviour::Tone
                | Behaviour::Crash
                | Behaviour::Hang
                | Behaviour::MidiTone
                | Behaviour::Callbacks
                | Behaviour::SlowLoader
                | Behaviour::OfflineCrash
        )
    }

    fn param_ids(self) -> &'static [u32] {
        match self {
            Behaviour::Tone | Behaviour::SlowLoader => &[PARAM_ID],
            Behaviour::Gain => &[PARAM_ID, POSITION_ID],
            Behaviour::Callbacks => &[PARAM_ID, COMMAND_ID, ACTIVATIONS_ID],
            _ => &[],
        }
    }

    fn param_count(self) -> u32 {
        self.param_ids().len() as u32
    }
}

pub struct Fixture;

impl Plugin for Fixture {
    type AudioProcessor<'a> = FixtureProcessor<'a>;
    type Shared<'a> = FixtureShared;
    type MainThread<'a> = FixtureMainThread<'a>;

    fn declare_extensions(builder: &mut PluginExtensions<Self>, _shared: Option<&FixtureShared>) {
        builder
            .register::<PluginAudioPorts>()
            .register::<PluginNotePorts>()
            .register::<PluginParams>()
            .register::<PluginState>()
            .register::<PluginLatency>()
            .register::<PluginTail>()
            .register::<PluginPresetLoad>()
            .register::<clack_extensions::gui::PluginGui>()
            .register::<clack_extensions::render::PluginRender>()
            .register::<clack_extensions::remote_controls::PluginRemoteControls>();
    }
}

pub struct FixtureShared {
    behaviour: Behaviour,
    param: AtomicU64,
    command: AtomicU32,
    main_command: AtomicU32,
    activations: AtomicU32,
    renamed: AtomicBool,
    flush_pending: AtomicBool,
    position: AtomicU64,
    latency: AtomicU32,
    blob: std::sync::Mutex<Vec<u8>>,
    pub gui: AtomicBool,
    pub loaded: std::sync::Arc<AtomicBool>,
    pub offline: AtomicBool,
}

impl FixtureShared {
    fn param(&self) -> f64 {
        f64::from_bits(self.param.load(Ordering::Relaxed))
    }

    fn set_param(&self, value: f64) {
        self.param
            .store(value.clamp(0.0, 1.0).to_bits(), Ordering::Relaxed);
    }

    fn level_event(&self, event: &ParamValueEvent) -> bool {
        let listed = self.behaviour.param_ids().contains(&PARAM_ID);

        !listed || event.cookie() == level_cookie()
    }

    fn handle(&self, event: &UnknownEvent) {
        let Some(CoreEventSpace::ParamValue(event)) = event.as_core_event() else {
            return;
        };

        match event.param_id().map(ClapId::get) {
            Some(PARAM_ID) if self.level_event(event) => self.set_param(event.value()),
            Some(COMMAND_ID) if self.behaviour == Behaviour::Callbacks => {
                self.command.store(event.value() as u32, Ordering::Release)
            }
            _ => {}
        }
    }
}

impl PluginShared<'_> for FixtureShared {}

pub struct FixtureMainThread<'a> {
    shared: &'a FixtureShared,
    host: HostMainThreadHandle<'a>,
}

impl<'a> PluginMainThread<'a, FixtureShared> for FixtureMainThread<'a> {
    fn on_main_thread(&self) {
        let Some(params) = self.host.get_extension::<HostParams>() else {
            return;
        };

        match Command::of(self.shared.main_command.swap(0, Ordering::AcqRel)) {
            Some(Command::Rescan) => {
                self.shared.renamed.store(true, Ordering::Release);
                params.rescan(
                    &self.host,
                    ParamRescanFlags::INFO | ParamRescanFlags::TEXT | ParamRescanFlags::VALUES,
                );
            }
            Some(Command::Clear) => {
                params.clear(&self.host, ClapId::new(PARAM_ID), ParamClearFlags::ALL)
            }
            Some(Command::Dirty) => {
                if let Some(state) = self
                    .host
                    .get_extension::<clack_extensions::state::HostState>()
                {
                    state.mark_dirty(&self.host);
                }
            }
            _ => {}
        }
    }
}

pub struct FixtureProcessor<'a> {
    shared: &'a FixtureShared,
    host: HostAudioProcessorHandle<'a>,
    notes: Vec<(i32, i16, f32)>,
    delay: [Vec<f32>; 2],
    delay_position: usize,
    frame: u64,
}

impl<'a> PluginAudioProcessor<'a, FixtureShared, FixtureMainThread<'a>> for FixtureProcessor<'a> {
    fn activate(
        host: HostAudioProcessorHandle<'a>,
        _main: &FixtureMainThread,
        shared: &'a FixtureShared,
        _config: PluginAudioConfiguration,
    ) -> Result<Self, PluginError> {
        shared.activations.fetch_add(1, Ordering::AcqRel);

        Ok(Self {
            shared,
            host,
            notes: Vec::with_capacity(64),
            delay: [vec![0.0; DELAY_FRAMES], vec![0.0; DELAY_FRAMES]],
            delay_position: 0,
            frame: 0,
        })
    }

    fn process(
        &mut self,
        process: Process,
        mut audio: Audio,
        events: Events,
    ) -> Result<ProcessStatus, PluginError> {
        let behaviour = self.shared.behaviour;

        if let Some(transport) = process.transport {
            let frames = (transport.song_pos_seconds.to_float() * 48_000.0).round() as u64;

            self.shared.position.store(frames, Ordering::Release);
        }

        if behaviour == Behaviour::Callbacks {
            for event in events.input {
                self.shared.handle(event);
            }

            self.run_command(events.output)?;
        }

        if behaviour.is_instrument() {
            let mut port = audio
                .output_port(0)
                .ok_or(PluginError::Message("no output port"))?;
            let mut channels = port
                .channels()?
                .into_f32()
                .ok_or(PluginError::Message("expected f32 output"))?;

            for batch in events.input.batch() {
                for event in batch.events() {
                    self.handle_instrument_event(event);
                }

                let level = self.shared.param() as f32
                    * self
                        .notes
                        .iter()
                        .map(|(_, _, velocity)| velocity)
                        .sum::<f32>();
                let bounds = batch.sample_bounds();
                let start = match bounds.0 {
                    std::ops::Bound::Included(start) => start,
                    _ => 0,
                };

                for channel in channels.iter_mut() {
                    for (index, sample) in channel[bounds].iter_mut().enumerate() {
                        let frame = self.frame + (start + index) as u64;

                        *sample = if frame.is_multiple_of(2) {
                            level
                        } else {
                            -level
                        };
                    }
                }
            }

            self.frame += u64::from(channels.frames_count());

            return Ok(ProcessStatus::Continue);
        }

        let mut pair = audio
            .port_pair(0)
            .ok_or(PluginError::Message("no port pair"))?;
        let mut channels = pair
            .channels()?
            .into_f32()
            .ok_or(PluginError::Message("expected f32"))?;

        for event in events.input {
            self.shared.handle(event);
        }

        let gain = if behaviour == Behaviour::Gain {
            self.shared.param() as f32
        } else {
            1.0
        };
        let frames = channels.frames_count() as usize;
        let start = self.delay_position;

        for (index, channel) in channels.iter_mut().enumerate().take(2) {
            let buffer = match channel {
                ChannelPair::InPlace(buffer) => buffer,
                ChannelPair::InputOutput(input, output) => {
                    output.copy_from_slice(input);
                    output
                }
                _ => continue,
            };

            if behaviour == Behaviour::Delay {
                let line = &mut self.delay[index];
                let mut position = start;

                for sample in buffer.iter_mut() {
                    std::mem::swap(&mut line[position], sample);
                    position = (position + 1) % DELAY_FRAMES;
                }
            } else {
                buffer.iter_mut().for_each(|sample| *sample *= gain);
            }
        }

        if behaviour == Behaviour::Delay {
            self.delay_position = (start + frames) % DELAY_FRAMES;
        }

        Ok(ProcessStatus::Continue)
    }

    fn reset(&mut self) {
        self.delay.iter_mut().for_each(|line| line.fill(0.0));
        self.delay_position = 0;
        self.frame = 0;
    }
}

impl FixtureProcessor<'_> {
    fn run_command(&mut self, output: &mut OutputEvents) -> Result<(), PluginError> {
        if self.shared.flush_pending.swap(false, Ordering::AcqRel) {
            self.shared.set_param(0.75);
            let _ = output.try_push(ParamValueEvent::new(
                0,
                ClapId::new(PARAM_ID),
                Pckn::match_all(),
                0.75,
            ));
        }

        let shared = self.host.shared();

        match Command::of(self.shared.command.swap(0, Ordering::AcqRel)) {
            Some(Command::Restart) => shared.request_restart(),
            Some(command @ (Command::Rescan | Command::Clear | Command::Dirty)) => {
                self.shared
                    .main_command
                    .store(command as u32, Ordering::Release);
                shared.request_callback();
            }
            Some(Command::Flush) => {
                self.shared.flush_pending.store(true, Ordering::Release);

                if let Some(params) = shared.get_extension::<HostParams>() {
                    params.request_flush(&shared);
                }
            }
            Some(Command::Flood) => {
                for index in 0..4_096 {
                    let _ = output.try_push(ParamValueEvent::new(
                        0,
                        ClapId::new(PARAM_ID),
                        Pckn::match_all(),
                        f64::from(index % 2),
                    ));
                }
            }
            Some(Command::Log) => {
                if let Some(log) = shared.get_extension::<HostLog>() {
                    log.log(
                        &shared,
                        LogSeverity::Warning,
                        c"logged from the audio thread",
                    );
                }
            }
            Some(Command::Fail) => return Err(PluginError::Message("asked to fail")),
            Some(Command::Latency) => {
                self.shared
                    .latency
                    .store(CHANGED_LATENCY, Ordering::Release);
                shared.request_restart();
            }
            None => {}
        }

        Ok(())
    }

    fn handle_instrument_event(&mut self, event: &UnknownEvent) {
        let midi_only = self.shared.behaviour == Behaviour::MidiTone;

        match event.as_core_event() {
            Some(CoreEventSpace::Midi(midi)) if midi_only => {
                let [status, key, velocity] = midi.data();
                let key = i16::from(key);

                match status & 0xf0 {
                    0x90 if velocity > 0 => {
                        if self.notes.len() < self.notes.capacity() {
                            self.notes.push((-1, key, f32::from(velocity) / 127.0));
                        }
                    }
                    0x80 | 0x90 => self.notes.retain(|(_, held, _)| *held != key),
                    _ => {}
                }
            }
            Some(CoreEventSpace::NoteOn(_) | CoreEventSpace::NoteOff(_)) if midi_only => {}
            Some(CoreEventSpace::NoteOn(_)) if !self.shared.loaded.load(Ordering::Acquire) => {}
            Some(CoreEventSpace::NoteOn(note)) => {
                let key = note.key().into_specific().unwrap_or(0) as i16;

                let offline = self.shared.offline.load(Ordering::Acquire);

                if key == 0 && self.shared.behaviour == Behaviour::Crash {
                    std::process::abort();
                }

                if offline && self.shared.behaviour == Behaviour::OfflineCrash {
                    std::process::abort();
                }

                let hangs_here = (self.shared.param() - HANGS_AT).abs() < 1e-6;

                if (key == 0 && self.shared.behaviour == Behaviour::Hang) || hangs_here {
                    loop {
                        std::thread::sleep(std::time::Duration::from_secs(3_600));
                    }
                }

                let id = note
                    .note_id()
                    .into_specific()
                    .map(|id| id as i32)
                    .unwrap_or(-1);

                if self.notes.len() < self.notes.capacity() {
                    self.notes.push((id, key, note.velocity() as f32));
                }
            }
            Some(CoreEventSpace::NoteExpression(expression))
                if expression.expression_type() == Some(NoteExpressionType::Volume) =>
            {
                let id = expression.note_id().into_specific().map(|id| id as i32);

                for note in self
                    .notes
                    .iter_mut()
                    .filter(|(held, _, _)| Some(*held) == id)
                {
                    note.2 *= expression.value() as f32;
                }
            }
            Some(CoreEventSpace::NoteOff(note)) => {
                let key = note.key().into_specific().map(|key| key as i16);
                let id = note.note_id().into_specific().map(|id| id as i32);

                self.notes.retain(|(held, held_key, _)| match id {
                    Some(id) => *held != id,
                    None => Some(*held_key) != key,
                });
            }
            _ => self.shared.handle(event),
        }
    }
}

impl PluginAudioProcessorParams for FixtureProcessor<'_> {
    fn flush(&mut self, input: &InputEvents, output: &mut OutputEvents) {
        for event in input {
            self.shared.handle(event);
        }

        if self.shared.behaviour == Behaviour::Callbacks {
            let _ = self.run_command(output);
        }
    }
}

impl PluginTailImpl for FixtureProcessor<'_> {
    fn get(&self) -> TailLength {
        if self.shared.behaviour == Behaviour::Delay {
            TailLength::Finite(DELAY_FRAMES as u32)
        } else {
            TailLength::Finite(0)
        }
    }
}

mod entry;
mod main_thread;

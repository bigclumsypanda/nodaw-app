use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::Arc;
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use clack_extensions::params::PluginParams;
use clack_extensions::tail::{PluginTail, TailLength};
use clack_host::events::event_types::{TransportEvent, TransportFlags};
use clack_host::events::EventFlags;
use clack_host::prelude::*;
use clack_host::utils::{BeatTime, SecondsTime};
use nodaw_plugin_ipc::ring::{
    BlockView, RingConsumer, RingEvent, Transport, EVENT_MIDI, EVENT_NOTE_OFF, EVENT_NOTE_ON,
    MAX_BLOCK, MAX_EVENTS,
};

use crate::events::{push_event, NoteTarget, OutputSink};
use crate::handlers::SidecarHost;
use crate::held_keys::HeldKeys;
use crate::param_cookies::ParamCookies;
use crate::realtime::{self, HostCode};

const PARAM_QUEUE: usize = 1_024;

const FLUSH_FRAMES: usize = 32;

pub const TAIL_UNKNOWN: u32 = u32::MAX - 1;
pub const TAIL_INFINITE: u32 = u32::MAX;

#[derive(Clone)]
pub struct Layout {
    pub inputs: Vec<u32>,
    pub main_input: Option<usize>,
    pub outputs: Vec<u32>,
    pub main_output: usize,
    pub notes: Option<NoteTarget>,
}

#[derive(Default)]
pub struct AudioStatus {
    pub tail: AtomicU32,
    pub errors: AtomicU32,
    pub flushes: std::sync::atomic::AtomicU64,
    pub thread: std::sync::atomic::AtomicI32,
}

pub struct Finished {
    pub processor: StoppedPluginAudioProcessor<SidecarHost>,
    pub consumer: RingConsumer,
    pub error: Option<&'static str>,
}

// Queried on the main thread: some plugins (Odin 2's CLAP build) abort on `get_extension` from another thread.
#[derive(Default)]
pub struct AudioExtensions {
    pub tail: Option<PluginTail>,
    pub params: Option<PluginParams>,
    pub cookies: ParamCookies,
    pub sample_rate: f64,
}

pub struct AudioThread {
    handle: JoinHandle<Finished>,
    stop: Arc<AtomicBool>,
    pub reset: Arc<AtomicBool>,
    pub params_in: rtrb::Producer<(u32, f64)>,
    pub params_out: rtrb::Consumer<(u32, f64)>,
    pub status: Arc<AudioStatus>,
}

impl AudioThread {
    pub fn start(
        processor: StoppedPluginAudioProcessor<SidecarHost>,
        consumer: RingConsumer,
        layout: Layout,
        extensions: AudioExtensions,
    ) -> std::io::Result<Self> {
        let stop = Arc::new(AtomicBool::new(false));
        let reset = Arc::new(AtomicBool::new(false));
        let status = Arc::new(AudioStatus {
            tail: AtomicU32::new(TAIL_UNKNOWN),
            ..AudioStatus::default()
        });
        let (params_in, params_from_control) = rtrb::RingBuffer::new(PARAM_QUEUE);
        let (params_to_control, params_out) = rtrb::RingBuffer::new(PARAM_QUEUE);
        let worker = Worker {
            buffers: Buffers::new(&layout),
            held: HeldKeys::new(),
            layout,
            extensions,
            stop: stop.clone(),
            reset: reset.clone(),
            status: status.clone(),
            params_in: params_from_control,
            params_out: params_to_control,
        };
        let handle = std::thread::Builder::new()
            .name("plugin-audio".into())
            .spawn(move || worker.run(processor, consumer))?;

        Ok(Self {
            handle,
            stop,
            reset,
            params_in,
            params_out,
            status,
        })
    }

    pub fn request_stop(&self) {
        self.stop.store(true, Ordering::Release);
    }

    pub fn join(self) -> Result<Finished, String> {
        self.handle
            .join()
            .map_err(|_| "the audio thread panicked".to_string())
    }
}

struct Worker {
    layout: Layout,
    extensions: AudioExtensions,
    buffers: Buffers,
    held: HeldKeys,
    stop: Arc<AtomicBool>,
    reset: Arc<AtomicBool>,
    status: Arc<AudioStatus>,
    params_in: rtrb::Consumer<(u32, f64)>,
    params_out: rtrb::Producer<(u32, f64)>,
}

impl Worker {
    fn run(
        mut self,
        processor: StoppedPluginAudioProcessor<SidecarHost>,
        mut consumer: RingConsumer,
    ) -> Finished {
        realtime::enter_audio_thread();
        self.status
            .thread
            .store(realtime::thread_id(), Ordering::Release);

        let mut processor = match processor.start_processing() {
            Ok(processor) => processor,
            Err(error) => {
                return Finished {
                    processor: error.into_stopped_processor(),
                    consumer,
                    error: Some("the plugin refused to start processing"),
                };
            }
        };
        let mut reset_seen = consumer.reset_seq();

        self.read_tail(&mut processor);

        let _host = HostCode::enter();

        while !self.stop.load(Ordering::Acquire) && !consumer.stop_requested() {
            let bell = consumer.doorbell();
            let mut processed = false;

            if self.reset.swap(false, Ordering::AcqRel) {
                self.reset(&mut processor);
            }

            while let Some(mut block) = consumer.claim() {
                let started = Instant::now();
                let mut view = block.view();

                if view.reset_seq != reset_seen {
                    reset_seen = view.reset_seq;
                    self.reset(&mut processor);
                }

                if !self.process(&mut processor, &mut view) {
                    view.output.iter_mut().for_each(|channel| channel.fill(0.0));
                    self.status.errors.fetch_add(1, Ordering::Relaxed);
                }

                processed = true;
                block.finish(started.elapsed());
            }

            if !processed {
                self.flush_idle(&mut processor);
            }

            if processor
                .access_shared_handler(|shared| shared.tail_changed.swap(false, Ordering::AcqRel))
            {
                self.read_tail(&mut processor);
            }

            consumer.record_allocations(realtime::audio_allocations());
            consumer.wait_for_work(bell, Some(Duration::from_millis(20)));
        }

        Finished {
            processor: processor.stop_processing(),
            consumer,
            error: None,
        }
    }

    fn read_tail(&self, processor: &mut StartedPluginAudioProcessor<SidecarHost>) {
        let _plugin = HostCode::plugin();
        let handle = processor.plugin_handle();
        let tail = match self.extensions.tail.map(|extension| extension.get(&handle)) {
            Some(TailLength::Finite(frames)) => frames.min(TAIL_UNKNOWN - 1),
            Some(TailLength::Infinite) => TAIL_INFINITE,
            None => TAIL_UNKNOWN,
        };

        self.status.tail.store(tail, Ordering::Release);
    }

    fn flush_idle(&mut self, processor: &mut StartedPluginAudioProcessor<SidecarHost>) {
        let requested = processor
            .access_shared_handler(|shared| shared.flush_requested.swap(false, Ordering::AcqRel));

        if !requested && self.params_in.is_empty() {
            return;
        }

        self.queue_params();

        let input = self.buffers.events.as_input();
        let mut sink = OutputSink::new(&mut self.params_out);
        let mut output = OutputEvents::from_buffer(&mut sink);
        let _plugin = HostCode::plugin();
        let mut handle = processor.plugin_handle();

        if let Some(params) = self.extensions.params.as_ref() {
            params.flush_active(&mut handle, &input, &mut output);
        }
    }

    fn queue_params(&mut self) {
        self.buffers.events.clear();

        // The producer may refill during the drain: bound the work by the preallocated event capacity, not queue emptiness.
        for _ in 0..PARAM_QUEUE {
            let Ok((id, value)) = self.params_in.pop() else {
                break;
            };

            self.buffers
                .events
                .push(&self.extensions.cookies.event(0, id, value));
        }
    }

    fn process(
        &mut self,
        processor: &mut StartedPluginAudioProcessor<SidecarHost>,
        block: &mut BlockView,
    ) -> bool {
        let frames = block.frames;

        self.queue_params();

        for event in block.events {
            self.track(event);
            push_event(
                &mut self.buffers.events,
                event,
                frames,
                self.layout.notes,
                &self.extensions.cookies,
            );
        }

        self.buffers.fill_inputs(&self.layout, block);

        let transport = transport(block, self.extensions.sample_rate);

        if !self.call_process(processor, frames, Some(block.position), transport.as_ref()) {
            return false;
        }

        let main = &self.buffers.outputs[self.layout.main_output];
        let [left, right] = &mut block.output;

        left.copy_from_slice(&main[0][..frames]);
        right.copy_from_slice(&main[main.len().min(2) - 1][..frames]);

        true
    }

    fn track(&mut self, event: &RingEvent) {
        let channel = event.channel.clamp(0, 15);

        match event.kind {
            EVENT_NOTE_ON => self.held.press(channel, event.key),
            EVENT_NOTE_OFF => self.held.release(channel, event.key),
            EVENT_MIDI if event.midi[0] & 0xF0 == 0xB0 && matches!(event.midi[1], 120 | 123) => {
                self.held.release_channel(i16::from(event.midi[0] & 0x0F));
            }
            _ => {}
        }
    }

    fn reset(&mut self, processor: &mut StartedPluginAudioProcessor<SidecarHost>) {
        if !self.held.is_empty() {
            self.release_held_notes(processor);
        }

        let _plugin = HostCode::plugin();

        processor.reset();
    }

    fn release_held_notes(&mut self, processor: &mut StartedPluginAudioProcessor<SidecarHost>) {
        self.queue_params();

        let Self {
            held,
            buffers,
            layout,
            extensions,
            ..
        } = self;

        held.drain(|channel, key| {
            push_event(
                &mut buffers.events,
                &RingEvent {
                    channel,
                    ..RingEvent::note_off(0, -1, key)
                },
                FLUSH_FRAMES,
                layout.notes,
                &extensions.cookies,
            );
        });

        self.buffers.silence_inputs(FLUSH_FRAMES);
        self.call_process(processor, FLUSH_FRAMES, None, None);
    }

    fn call_process(
        &mut self,
        processor: &mut StartedPluginAudioProcessor<SidecarHost>,
        frames: usize,
        position: Option<u64>,
        transport: Option<&TransportEvent>,
    ) -> bool {
        let buffers = &mut self.buffers;
        let inputs = buffers
            .input_ports
            .with_input_buffers(buffers.inputs.iter_mut().map(|port| {
                AudioPortBuffer {
                    latency: 0,
                    channels: AudioPortBufferType::f32_input_only(
                        port.iter_mut()
                            .map(|buffer| InputChannel::variable(&mut buffer[..frames])),
                    ),
                }
            }));
        let mut outputs = buffers
            .output_ports
            .with_output_buffers(buffers.outputs.iter_mut().map(|port| AudioPortBuffer {
                latency: 0,
                channels: AudioPortBufferType::f32_output_only(
                    port.iter_mut().map(|buffer| &mut buffer[..frames]),
                ),
            }));
        let mut sink = OutputSink::new(&mut self.params_out);
        let processed = {
            let _plugin = HostCode::plugin();

            processor.process(
                &inputs,
                &mut outputs,
                &buffers.events.as_input(),
                &mut OutputEvents::from_buffer(&mut sink),
                position,
                transport,
            )
        };

        processed.is_ok()
    }
}

struct Buffers {
    inputs: Vec<Vec<Vec<f32>>>,
    outputs: Vec<Vec<Vec<f32>>>,
    input_ports: AudioPorts,
    output_ports: AudioPorts,
    events: EventBuffer,
}

impl Buffers {
    fn new(layout: &Layout) -> Self {
        let ports = |channels: &[u32]| -> Vec<Vec<Vec<f32>>> {
            channels
                .iter()
                .map(|count| (0..(*count).max(1)).map(|_| vec![0.0; MAX_BLOCK]).collect())
                .collect()
        };
        let total = |channels: &[u32]| {
            channels
                .iter()
                .map(|count| (*count).max(1) as usize)
                .sum::<usize>()
        };

        Self {
            inputs: ports(&layout.inputs),
            outputs: ports(&layout.outputs),
            input_ports: AudioPorts::with_capacity(total(&layout.inputs), layout.inputs.len()),
            output_ports: AudioPorts::with_capacity(total(&layout.outputs), layout.outputs.len()),
            events: EventBuffer::with_capacity(MAX_EVENTS + PARAM_QUEUE),
        }
    }

    fn silence_inputs(&mut self, frames: usize) {
        self.inputs
            .iter_mut()
            .flatten()
            .for_each(|buffer| buffer[..frames].fill(0.0));
    }

    fn fill_inputs(&mut self, layout: &Layout, block: &BlockView) {
        let frames = block.frames;

        for (index, port) in self.inputs.iter_mut().enumerate() {
            for (channel, buffer) in port.iter_mut().enumerate() {
                let main = layout.main_input == Some(index);

                match block.input.get(channel.min(1)) {
                    Some(input) if main => buffer[..frames].copy_from_slice(input),
                    _ => buffer[..frames].fill(0.0),
                }
            }
        }
    }
}

pub fn bar_of(transport: &Transport) -> (f64, u16, u16) {
    if transport.numerator == 0 || transport.denominator == 0 {
        return ((transport.beats / 4.0).floor() * 4.0, 4, 4);
    }

    (
        transport.bar_start,
        transport.numerator,
        transport.denominator,
    )
}

fn transport(block: &BlockView, sample_rate: f64) -> Option<TransportEvent> {
    let state = block.transport;

    if state.tempo <= 0.0 {
        return None;
    }

    let mut flags = TransportFlags::HAS_TEMPO
        | TransportFlags::HAS_BEATS_TIMELINE
        | TransportFlags::HAS_SECONDS_TIMELINE
        | TransportFlags::HAS_TIME_SIGNATURE;

    if state.playing != 0 {
        flags |= TransportFlags::IS_PLAYING;
    }

    let seconds = block.position as f64
        / if sample_rate > 0.0 {
            sample_rate
        } else {
            48_000.0
        };

    Some(TransportEvent {
        header: clack_host::events::EventHeader::new_core(0, EventFlags::empty()),
        flags,
        song_pos_beats: BeatTime::from_float(state.beats),
        song_pos_seconds: SecondsTime::from_float(seconds),
        tempo: state.tempo,
        tempo_inc: 0.0,
        loop_start_beats: BeatTime::from_int(0),
        loop_end_beats: BeatTime::from_int(0),
        loop_start_seconds: SecondsTime::from_int(0),
        loop_end_seconds: SecondsTime::from_int(0),
        bar_start: BeatTime::from_float(bar_of(&state).0),
        bar_number: if state.numerator == 0 {
            (state.beats / 4.0).floor() as i32
        } else {
            state.bar
        },
        time_signature_numerator: bar_of(&state).1,
        time_signature_denominator: bar_of(&state).2,
    })
}

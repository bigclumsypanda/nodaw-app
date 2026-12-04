use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::Arc;
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use nodaw_plugin_ipc::ring::{
    BlockView, RingConsumer, RingEvent, Transport, EVENT_MIDI, EVENT_NOTE_EXPRESSION,
    EVENT_NOTE_OFF, EVENT_NOTE_ON, EVENT_PARAM, EXPRESSION_PRESSURE, EXPRESSION_TUNING,
    EXPRESSION_VOLUME, MAX_EVENTS,
};
use vst3::Steinberg::kResultOk;
use vst3::Steinberg::Vst::Event_::EventTypes_::{kNoteExpressionValueEvent, kPolyPressureEvent};
use vst3::Steinberg::Vst::ProcessContext_::StatesAndFlags_::{
    kBarPositionValid, kContTimeValid, kPlaying, kProjectTimeMusicValid, kSystemTimeValid,
    kTempoValid, kTimeSigValid,
};
use vst3::Steinberg::Vst::ProcessModes_;
use vst3::Steinberg::Vst::{
    ControllerNumbers_, Event, Event__type0, IAudioProcessor, IAudioProcessorTrait, IEventList,
    IParameterChanges, NoteExpressionValueEvent, ParamID, PolyPressureEvent, ProcessContext,
    ProcessData, SymbolicSampleSizes_,
};
use vst3::{ComPtr, ComWrapper};

use super::buffers::Buffers;
use super::instance::{normalized, MidiMap};
use super::params::{EventList, ParamChanges};
use crate::audio::{AudioStatus, TAIL_INFINITE, TAIL_UNKNOWN};
use crate::realtime::{self, HostCode};

mod notes;
mod tail;

const PARAM_QUEUE: usize = 1_024;
const FLUSH_FRAMES: usize = 32;

#[derive(Clone)]
pub struct Layout {
    pub inputs: Vec<u32>,
    pub main_input: Option<usize>,
    pub outputs: Vec<u32>,
    pub main_output: usize,
}

pub struct Setup {
    pub processor: ComPtr<IAudioProcessor>,
    pub layout: Layout,
    pub mode: i32,
    pub sample_rate: f64,
    pub steps: Vec<(ParamID, u32)>,
    pub midi: MidiMap,
    pub expressions: u8,
}

struct Sendable(Setup);

// SAFETY: see above; the control thread does not touch the processor while
// the audio thread owns it, and gets it back through `join`.
unsafe impl Send for Sendable {}

pub struct Finished {
    pub error: Option<&'static str>,
    pub consumer: RingConsumer,
}

pub struct AudioThread {
    handle: JoinHandle<Finished>,
    stop: Arc<AtomicBool>,
    pub reset: Arc<AtomicBool>,
    pub params_in: rtrb::Producer<(ParamID, f64)>,
    pub params_out: rtrb::Consumer<(ParamID, f64)>,
    pub status: Arc<AudioStatus>,
}

impl AudioThread {
    pub fn start(setup: Setup, consumer: RingConsumer) -> std::io::Result<Self> {
        let stop = Arc::new(AtomicBool::new(false));
        let reset = Arc::new(AtomicBool::new(false));
        let status = Arc::new(AudioStatus {
            tail: AtomicU32::new(TAIL_UNKNOWN),
            ..AudioStatus::default()
        });
        let (params_in, from_control) = rtrb::RingBuffer::new(PARAM_QUEUE);
        let (to_control, params_out) = rtrb::RingBuffer::new(PARAM_QUEUE);
        let sendable = Sendable(setup);
        let (stop_flag, reset_flag, status_flag) = (stop.clone(), reset.clone(), status.clone());
        let handle = std::thread::Builder::new()
            .name("plugin-audio".into())
            .spawn(move || {
                let Sendable(setup) = sendable;
                let worker = Worker::new(
                    setup,
                    stop_flag,
                    reset_flag,
                    status_flag,
                    from_control,
                    to_control,
                );

                worker.run(consumer)
            })?;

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

pub fn flush_once(setup: Setup, changes: &[(ParamID, f64)]) -> Vec<(ParamID, f64)> {
    let (mut producer, params_in) = rtrb::RingBuffer::new(PARAM_QUEUE);
    let (params_out, mut consumer) = rtrb::RingBuffer::new(PARAM_QUEUE);
    let status = Arc::new(AudioStatus {
        tail: AtomicU32::new(TAIL_UNKNOWN),
        ..AudioStatus::default()
    });
    let flag = Arc::new(AtomicBool::new(false));

    for change in changes.iter().take(PARAM_QUEUE) {
        let _ = producer.push(*change);
    }

    let mut worker = Worker::new(setup, flag.clone(), flag, status, params_in, params_out);

    // SAFETY: the processing calls around one flush, on this thread.
    unsafe {
        worker.processor.setProcessing(1);
        worker.flush_params();
        worker.processor.setProcessing(0);
    }

    std::iter::from_fn(|| consumer.pop().ok()).collect()
}

struct Worker {
    processor: ComPtr<IAudioProcessor>,
    layout: Layout,
    mode: i32,
    sample_rate: f64,
    steps: Vec<(ParamID, u32)>,
    midi: MidiMap,
    expressions: u8,
    continuous: i64,
    started: Instant,
    stop: Arc<AtomicBool>,
    reset: Arc<AtomicBool>,
    status: Arc<AudioStatus>,
    params_in: rtrb::Consumer<(ParamID, f64)>,
    params_out: rtrb::Producer<(ParamID, f64)>,
    buffers: Buffers,
    input_changes: ComWrapper<ParamChanges>,
    output_changes: ComWrapper<ParamChanges>,
    input_events: ComWrapper<EventList>,
    output_events: ComWrapper<EventList>,
    context: ProcessContext,
    held: notes::HeldNotes,
}

impl Worker {
    fn new(
        setup: Setup,
        stop: Arc<AtomicBool>,
        reset: Arc<AtomicBool>,
        status: Arc<AudioStatus>,
        params_in: rtrb::Consumer<(ParamID, f64)>,
        params_out: rtrb::Producer<(ParamID, f64)>,
    ) -> Self {
        Self {
            buffers: Buffers::new(&setup.layout),
            processor: setup.processor,
            layout: setup.layout,
            mode: setup.mode,
            sample_rate: setup.sample_rate,
            steps: setup.steps,
            midi: setup.midi,
            expressions: setup.expressions,
            continuous: 0,
            started: Instant::now(),
            stop,
            reset,
            status,
            params_in,
            params_out,
            input_changes: ParamChanges::new(),
            output_changes: ParamChanges::new(),
            input_events: EventList::new(MAX_EVENTS),
            output_events: EventList::new(MAX_EVENTS),
            // SAFETY: a plain C struct; zero is "nothing valid".
            context: unsafe { std::mem::zeroed() },
            held: notes::HeldNotes::new(),
        }
    }

    fn run(mut self, mut consumer: RingConsumer) -> Finished {
        realtime::enter_audio_thread();
        self.status
            .thread
            .store(realtime::thread_id(), Ordering::Release);

        // SAFETY: the VST3 processing calls, on the thread that processes.
        if unsafe { self.processor.setProcessing(1) } != kResultOk {
            // Plugins return kNotImplemented here freely; a refusal to process shows as failed blocks.
        }

        let mut reset_seen = consumer.reset_seq();

        self.read_tail();

        let _host = HostCode::enter();

        while !self.stop.load(Ordering::Acquire) && !consumer.stop_requested() {
            let bell = consumer.doorbell();
            let mut processed = false;

            if self.reset.swap(false, Ordering::AcqRel) {
                self.restart_processing();
            }

            while let Some(mut block) = consumer.claim() {
                let started = Instant::now();
                let mut view = block.view();

                if view.reset_seq != reset_seen {
                    reset_seen = view.reset_seq;
                    self.restart_processing();
                }

                if !self.process(&mut view) {
                    view.output.iter_mut().for_each(|channel| channel.fill(0.0));
                    self.status.errors.fetch_add(1, Ordering::Relaxed);
                }

                processed = true;
                block.finish(started.elapsed());
            }

            if !processed && !self.params_in.is_empty() {
                self.flush_params();
            }

            self.status.flushes.fetch_add(1, Ordering::Release);

            consumer.record_allocations(realtime::audio_allocations());
            consumer.wait_for_work(bell, Some(Duration::from_millis(20)));
        }

        // SAFETY: as above.
        unsafe {
            let _plugin = HostCode::plugin();

            self.processor.setProcessing(0);
        }

        Finished {
            error: None,
            consumer,
        }
    }

    fn restart_processing(&mut self) {
        self.release_held_notes();

        {
            let _plugin = HostCode::plugin();

            // SAFETY: as above.
            unsafe {
                self.processor.setProcessing(0);
                self.processor.setProcessing(1);
            }
        }

        if self.mode == ProcessModes_::kOffline as i32 {
            self.render_tail_away();
        }
    }

    fn read_tail(&self) {
        let _plugin = HostCode::plugin();
        // SAFETY: as above.
        let tail = unsafe { self.processor.getTailSamples() };
        let tail = if tail == vst3::Steinberg::Vst::kInfiniteTail {
            TAIL_INFINITE
        } else {
            tail.min(TAIL_UNKNOWN - 1)
        };

        self.status.tail.store(tail, Ordering::Release);
    }

    fn steps(&self, id: ParamID) -> u32 {
        self.steps
            .binary_search_by_key(&id, |(param, _)| *param)
            .map_or(0, |index| self.steps[index].1)
    }

    fn queue_params(&mut self) {
        self.input_changes.clear();

        for _ in 0..PARAM_QUEUE {
            let Ok((id, value)) = self.params_in.pop() else {
                break;
            };

            self.input_changes.push(id, 0, value);
        }
    }

    fn flush_params(&mut self) {
        self.queue_params();
        self.output_changes.clear();
        self.input_events.clear();
        self.output_events.clear();
        self.buffers.silence(FLUSH_FRAMES);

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

    fn process(&mut self, block: &mut BlockView) -> bool {
        let frames = block.frames;

        self.queue_params();
        self.output_changes.clear();
        self.input_events.clear();
        self.output_events.clear();

        for event in block.events {
            self.push_event(event, frames);
        }

        self.buffers.fill_inputs(&self.layout, block);
        self.buffers.clear_output_flags();
        self.set_context(block.position, &block.transport);

        let mut data = self.data(frames, true);
        let result = {
            let _plugin = HostCode::plugin();

            // SAFETY: every pointer in `data` lives through the call.
            unsafe { self.processor.process(&mut data) }
        };

        self.forward_output_changes();

        if result != kResultOk {
            return false;
        }

        self.buffers
            .honour_output_flags(self.layout.main_output, frames);

        let main = &self.buffers.outputs[self.layout.main_output];
        let [left, right] = &mut block.output;

        left.copy_from_slice(&main[0][..frames]);
        right.copy_from_slice(&main[main.len().min(2) - 1][..frames]);
        self.continuous += frames as i64;

        true
    }

    fn data(&mut self, frames: usize, with_context: bool) -> ProcessData {
        ProcessData {
            processMode: self.mode,
            symbolicSampleSize: SymbolicSampleSizes_::kSample32 as i32,
            numSamples: frames as i32,
            numInputs: self.buffers.input_buses.len() as i32,
            numOutputs: self.buffers.output_buses.len() as i32,
            inputs: self.buffers.input_buses.as_mut_ptr(),
            outputs: self.buffers.output_buses.as_mut_ptr(),
            inputParameterChanges: com_pointer::<ParamChanges, IParameterChanges>(
                &self.input_changes,
            ),
            outputParameterChanges: com_pointer::<ParamChanges, IParameterChanges>(
                &self.output_changes,
            ),
            inputEvents: com_pointer::<EventList, IEventList>(&self.input_events),
            outputEvents: com_pointer::<EventList, IEventList>(&self.output_events),
            processContext: if with_context {
                &mut self.context
            } else {
                std::ptr::null_mut()
            },
        }
    }

    fn forward_output_changes(&mut self) {
        for (id, value) in self.output_changes.last_values() {
            let _ = self.params_out.push((id, value));
        }
    }

    fn set_context(&mut self, position: u64, transport: &Transport) {
        let context = &mut self.context;

        context.sampleRate = self.sample_rate;
        context.projectTimeSamples = position as i64;
        context.continousTimeSamples = self.continuous;
        context.systemTime = self.started.elapsed().as_nanos() as i64;
        context.state = kContTimeValid as u32 | kSystemTimeValid as u32;

        if transport.tempo > 0.0 {
            let (bar_start, numerator, denominator) = crate::audio::bar_of(transport);

            context.tempo = transport.tempo;
            context.projectTimeMusic = transport.beats;
            context.barPositionMusic = bar_start;
            context.timeSigNumerator = i32::from(numerator);
            context.timeSigDenominator = i32::from(denominator);
            context.state |= kTempoValid as u32
                | kProjectTimeMusicValid as u32
                | kBarPositionValid as u32
                | kTimeSigValid as u32;
        }

        if transport.playing != 0 {
            context.state |= kPlaying as u32;
        }
    }

    fn push_event(&mut self, event: &nodaw_plugin_ipc::ring::RingEvent, frames: usize) {
        let offset = event.offset.min(frames.saturating_sub(1) as u32) as i32;

        match event.kind {
            EVENT_NOTE_ON => self.note(
                offset,
                true,
                event.channel.clamp(0, 15),
                event.key,
                event.value as f32,
                event.note_id,
            ),
            EVENT_NOTE_OFF => self.note(
                offset,
                false,
                event.channel.clamp(0, 15),
                event.key,
                0.0,
                event.note_id,
            ),
            EVENT_PARAM => {
                let value = normalized(event.value, self.steps(event.param));

                self.input_changes.push(event.param, offset, value);
            }
            EVENT_MIDI => self.midi(offset, event.midi),
            EVENT_NOTE_EXPRESSION => self.expression(offset, event),
            _ => {}
        }
    }

    fn expression(&mut self, offset: i32, event: &RingEvent) {
        if event.param == EXPRESSION_PRESSURE {
            return self.poly_pressure(
                offset,
                event.channel.max(0),
                event.key,
                event.value as f32,
                event.note_id,
            );
        }

        let supported = event.param <= 5 && self.expressions & (1 << event.param) != 0;

        if !supported || event.note_id < 0 {
            return;
        }

        let value = match event.param {
            EXPRESSION_VOLUME => event.value / 4.0,
            EXPRESSION_TUNING => 0.5 + event.value / 240.0,
            _ => event.value,
        };

        self.input_events.push(Event {
            busIndex: 0,
            sampleOffset: offset,
            ppqPosition: 0.0,
            flags: 0,
            r#type: kNoteExpressionValueEvent as u16,
            __field0: Event__type0 {
                noteExpressionValue: NoteExpressionValueEvent {
                    typeId: event.param,
                    noteId: event.note_id,
                    value: value.clamp(0.0, 1.0),
                },
            },
        });
    }

    fn poly_pressure(&mut self, offset: i32, channel: i16, key: i16, pressure: f32, note_id: i32) {
        if !(0..128).contains(&key) {
            return;
        }

        self.input_events.push(Event {
            busIndex: 0,
            sampleOffset: offset,
            ppqPosition: 0.0,
            flags: 0,
            r#type: kPolyPressureEvent as u16,
            __field0: Event__type0 {
                polyPressure: PolyPressureEvent {
                    channel,
                    pitch: key,
                    pressure: pressure.clamp(0.0, 1.0),
                    noteId: note_id,
                },
            },
        });
    }

    fn midi(&mut self, offset: i32, bytes: [u8; 4]) {
        let channel = bytes[0] & 0x0F;
        let (key, value) = (bytes[1] & 0x7F, bytes[2] & 0x7F);

        if bytes[0] & 0xF0 == 0xB0 && (key == notes::ALL_SOUND_OFF || key >= notes::ALL_NOTES_OFF) {
            self.end_held_notes(offset, Some(i16::from(channel)));
        }

        let mapped = match bytes[0] & 0xF0 {
            0x90 if value > 0 => {
                return self.note(
                    offset,
                    true,
                    i16::from(channel),
                    i16::from(key),
                    f32::from(value) / 127.0,
                    -1,
                )
            }
            0x80 | 0x90 => {
                return self.note(offset, false, i16::from(channel), i16::from(key), 0.0, -1)
            }
            0xA0 => {
                return self.poly_pressure(
                    offset,
                    i16::from(channel),
                    i16::from(key),
                    f32::from(value) / 127.0,
                    -1,
                )
            }
            0xB0 => self
                .midi
                .get(channel, usize::from(key))
                .map(|id| (id, f64::from(value) / 127.0)),
            0xD0 => self
                .midi
                .get(channel, ControllerNumbers_::kAfterTouch as usize)
                .map(|id| (id, f64::from(key) / 127.0)),
            0xC0 => self
                .midi
                .get(channel, ControllerNumbers_::kCtrlProgramChange as usize)
                .map(|id| {
                    let steps = self.steps(id);

                    if steps == 0 {
                        (id, f64::from(key) / 127.0)
                    } else {
                        (id, (f64::from(key) / f64::from(steps)).min(1.0))
                    }
                }),
            0xE0 => {
                let bend = (u16::from(value) << 7) | u16::from(key);

                self.midi
                    .get(channel, ControllerNumbers_::kPitchBend as usize)
                    .map(|id| (id, f64::from(bend) / 16_383.0))
            }
            _ => None,
        };

        if let Some((id, value)) = mapped {
            self.input_changes.push(id, offset, value);
        }
    }
}

fn com_pointer<C: vst3::Class, I: vst3::Interface>(object: &ComWrapper<C>) -> *mut I
where
    C::Interfaces: vst3::com_scrape_types::MakeHeader<C, ComWrapper<C>>,
{
    object
        .as_com_ref::<I>()
        .map_or(std::ptr::null_mut(), |pointer| pointer.as_ptr())
}

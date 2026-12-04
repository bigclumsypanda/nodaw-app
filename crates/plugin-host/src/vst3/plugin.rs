use std::collections::BTreeMap;
use std::sync::atomic::Ordering;
use std::sync::mpsc::SyncSender;

use nodaw_plugin_ipc::control::{KeyswitchInfo, Notice, ParamInfo, ParamValue};
use nodaw_plugin_ipc::ring::{RingConsumer, RingWaker};
use vst3::Steinberg::kResultOk;
use vst3::Steinberg::Vst::RestartFlags_::{
    kIoChanged, kLatencyChanged, kMidiCCAssignmentChanged, kNoteExpressionChanged,
    kParamTitlesChanged, kParamValuesChanged, kReloadComponent,
};
use vst3::Steinberg::Vst::{
    BusDirections_, IAudioProcessorTrait, IComponentTrait, MediaTypes_, ParamID, ProcessModes_,
    ProcessSetup, SpeakerArrangement, SymbolicSampleSizes_,
};

use super::audio::{flush_once, AudioThread, Layout, Setup};
use super::editor::{self, Editor, EditorEvent};
use super::instance::{normalized, plain, Instance};
use super::module::Module;
use super::state::{Chunks, VstPreset, PRESET_LIMIT};
use super::{parse_uid, uid_string};
use crate::audio::TAIL_UNKNOWN;
use crate::clap_plugin::Load;
use crate::hosted::{Hosted, LoadedInfo};

mod programs;

pub struct Vst3Plugin {
    // Fields drop in order: the editor and the audio thread before the instance, the instance before its module.
    editor: Option<Editor>,
    audio: Option<AudioThread>,
    instance: Instance,
    _module: Module,
    class_id: String,
    consumer: Option<RingConsumer>,
    waker: RingWaker,
    sample_rate: f64,
    max_block: u32,
    offline: bool,
    notices: SyncSender<Notice>,
    steps: Vec<(ParamID, u32)>,
    pending: Vec<(ParamID, f64)>,
    reported_tail: u32,
    reported_thread: i32,
    reported_errors: u32,
    // Some plugins (LSP) crash on a state load before `setupProcessing` gave them sample rate and block size.
    set_up: bool,
    name: String,
    vendor: String,
    reported_loading: bool,
    warmed: bool,
}

const EDITOR_WARM_UP: std::time::Duration = std::time::Duration::from_millis(500);

fn needs_editor_warm_up(name: &str, vendor: &str) -> bool {
    vendor.to_lowercase().contains("audio modeling") || name.starts_with("SWAM ")
}

impl Vst3Plugin {
    pub fn load(load: &Load) -> Result<Self, String> {
        let class = parse_uid(load.plugin_id).ok_or("not a VST3 plugin id")?;
        let consumer = RingConsumer::open(load.ring)
            .map_err(|error| format!("cannot open the ring: {error}"))?;
        let waker = consumer
            .waker()
            .map_err(|error| format!("cannot open the ring: {error}"))?;
        let module = Module::load(load.path)?;
        let instance = Instance::create(&module, &class)?;
        let (name, vendor) = super::scan::identity(&module, &class);

        if instance
            .audio_buses(false)
            .iter()
            .all(|bus| bus.channels == 0)
        {
            return Err("the plugin has no audio output".into());
        }

        Ok(Self {
            steps: instance.steps(),
            editor: None,
            audio: None,
            instance,
            _module: module,
            class_id: uid_string(&class),
            consumer: Some(consumer),
            waker,
            sample_rate: load.sample_rate,
            max_block: load.max_block,
            offline: false,
            notices: load.notices.clone(),
            pending: Vec::new(),
            reported_tail: TAIL_UNKNOWN,
            reported_thread: 0,
            reported_errors: 0,
            set_up: false,
            name,
            vendor,
            reported_loading: false,
            warmed: false,
        })
    }

    fn warm_up_editor(&mut self) {
        if self.warmed || self.editor.is_some() || !needs_editor_warm_up(&self.name, &self.vendor) {
            return;
        }

        self.warmed = true;

        if let Some(controller) = self.instance.controller.as_ref() {
            editor::warm_up(controller, EDITOR_WARM_UP);
        }
    }

    fn notify(&self, notice: Notice) -> bool {
        self.notices.try_send(notice).is_ok()
    }

    fn step_count(&self, id: ParamID) -> u32 {
        self.steps
            .binary_search_by_key(&id, |(param, _)| *param)
            .map_or(0, |index| self.steps[index].1)
    }

    fn mode(&self) -> i32 {
        let mode = if self.offline {
            ProcessModes_::kOffline
        } else {
            ProcessModes_::kRealtime
        };

        mode as i32
    }

    fn prepare_buses(&self) -> Result<Layout, String> {
        let component = &self.instance.component;
        let processor = &self.instance.processor;
        let inputs = self.instance.audio_buses(true);
        let outputs = self.instance.audio_buses(false);
        let main = |buses: &[super::instance::Bus]| {
            buses
                .iter()
                .position(|bus| bus.main)
                .or((!buses.is_empty()).then_some(0))
        };
        let main_input = main(&inputs);
        let main_output = main(&outputs).ok_or("the plugin has no audio output")?;
        let arrangement = |input: bool, index: usize| -> SpeakerArrangement {
            let direction = if input {
                BusDirections_::kInput
            } else {
                BusDirections_::kOutput
            } as i32;
            let mut arrangement: SpeakerArrangement = 0;

            // SAFETY: a main-thread query.
            unsafe {
                processor.getBusArrangement(direction, index as i32, &mut arrangement);
            }

            arrangement
        };
        let mut input_arrangements: Vec<SpeakerArrangement> = (0..inputs.len())
            .map(|index| arrangement(true, index))
            .collect();
        let mut output_arrangements: Vec<SpeakerArrangement> = (0..outputs.len())
            .map(|index| arrangement(false, index))
            .collect();

        // SAFETY: main-thread setup calls before activation, as the SDK host makes them:
        // the arrangement first, then the buses on — iPlug2 rebuilds its buses in
        // `setBusArrangements`, forgetting which ones were activated (Neural Amp Modeler
        // played silence).
        unsafe {
            processor.setBusArrangements(
                input_arrangements.as_mut_ptr(),
                input_arrangements.len() as i32,
                output_arrangements.as_mut_ptr(),
                output_arrangements.len() as i32,
            );

            for (index, _) in inputs.iter().enumerate() {
                component.activateBus(
                    MediaTypes_::kAudio as i32,
                    BusDirections_::kInput as i32,
                    index as i32,
                    u8::from(Some(index) == main_input),
                );
            }

            for (index, _) in outputs.iter().enumerate() {
                component.activateBus(
                    MediaTypes_::kAudio as i32,
                    BusDirections_::kOutput as i32,
                    index as i32,
                    u8::from(index == main_output),
                );
            }

            if !self.instance.event_inputs().is_empty() {
                component.activateBus(
                    MediaTypes_::kEvent as i32,
                    BusDirections_::kInput as i32,
                    0,
                    1,
                );
            }
        }

        let channels = |buses: Vec<super::instance::Bus>| -> Vec<u32> {
            buses.iter().map(|bus| bus.channels).collect()
        };
        let layout = Layout {
            inputs: channels(self.instance.audio_buses(true)),
            main_input,
            outputs: channels(self.instance.audio_buses(false)),
            main_output,
        };

        if layout.outputs.get(main_output).copied().unwrap_or(0) == 0 {
            return Err("the plugin's main output has no channels".into());
        }

        Ok(layout)
    }

    fn ensure_setup(&mut self) -> Result<(), String> {
        if self.set_up {
            return Ok(());
        }

        self.prepare_buses()?;
        self.setup_processing()
    }

    fn setup_processing(&mut self) -> Result<(), String> {
        let mut setup = ProcessSetup {
            processMode: self.mode(),
            symbolicSampleSize: SymbolicSampleSizes_::kSample32 as i32,
            maxSamplesPerBlock: self.max_block as i32,
            sampleRate: self.sample_rate,
        };

        // SAFETY: a main-thread call while inactive.
        if unsafe { self.instance.processor.setupProcessing(&mut setup) } != kResultOk {
            return Err("the plugin refused the sample rate or block size".into());
        }

        self.set_up = true;

        Ok(())
    }

    fn setup(&self, layout: Layout) -> Setup {
        Setup {
            processor: self.instance.processor.clone(),
            layout,
            mode: self.mode(),
            sample_rate: self.sample_rate,
            steps: self.steps.clone(),
            midi: self.instance.midi_map(),
            expressions: self.instance.note_expressions(),
        }
    }

    fn flush_pending(&mut self) -> Result<(), String> {
        if self.pending.is_empty() || self.audio.is_some() {
            return Ok(());
        }

        let layout = self.prepare_buses()?;

        self.setup_processing()?;

        // SAFETY: activation around the flush, on the main thread.
        unsafe {
            self.instance.component.setActive(1);
        }

        let changes = std::mem::take(&mut self.pending);
        let output = flush_once(self.setup(layout), &changes);

        // SAFETY: as above.
        unsafe {
            self.instance.component.setActive(0);
        }

        self.apply_plugin_changes(output);

        Ok(())
    }

    fn apply_plugin_changes(&self, changes: impl IntoIterator<Item = (ParamID, f64)>) {
        let latest: BTreeMap<ParamID, f64> = changes.into_iter().collect();

        for (id, value) in latest {
            self.instance.set_normalized(id, value);
            self.notify(Notice::ParamChanged {
                id,
                value: plain(value, f64::from(self.step_count(id))),
            });
        }
    }

    fn queue(&mut self, id: ParamID, normalized: f64) -> Result<(), String> {
        if let Some(audio) = self.audio.as_mut() {
            audio
                .params_in
                .push((id, normalized))
                .map_err(|_| "too many parameter changes queued".to_string())?;
            self.waker.wake();

            return Ok(());
        }

        self.pending.retain(|(known, _)| *known != id);
        self.pending.push((id, normalized));

        Ok(())
    }

    fn settle(&self) {
        let Some(audio) = self.audio.as_ref() else {
            return;
        };
        let deadline = std::time::Instant::now() + std::time::Duration::from_millis(500);
        let before = audio.status.flushes.load(Ordering::Acquire);

        self.waker.wake();

        while std::time::Instant::now() < deadline {
            let drained = audio.params_in.slots() == audio.params_in.buffer().capacity();

            if drained && audio.status.flushes.load(Ordering::Acquire) > before + 1 {
                return;
            }

            self.waker.wake();
            std::thread::sleep(std::time::Duration::from_millis(1));
        }
    }

    fn restart(&mut self) {
        let restarted = self.deactivate().and_then(|()| self.activate());
        let notice = match restarted {
            Ok(()) => Notice::Restarted {
                latency: self.instance.latency(),
            },
            Err(message) => Notice::Log {
                severity: "error".into(),
                message: format!("restart failed: {message}"),
            },
        };

        self.notify(notice);
    }

    fn serve_handler(&mut self) {
        let edits = self.instance.handler.take_edits();

        for (id, value) in edits {
            let _ = self.queue(id, value);
            self.notify(Notice::ParamChanged {
                id,
                value: plain(value, f64::from(self.step_count(id))),
            });
        }

        if self.instance.handler.dirty.swap(false, Ordering::AcqRel) {
            self.notify(Notice::StateDirty);
        }

        let loading = self.instance.handler.busy();

        if loading != self.reported_loading && self.notify(Notice::Loading { loading }) {
            self.reported_loading = loading;
        }

        let flags = self.instance.handler.take_restart();
        let steps = (flags & kParamTitlesChanged != 0).then(|| self.instance.steps());
        let tables = flags & (kMidiCCAssignmentChanged | kNoteExpressionChanged) != 0
            || steps.as_ref().is_some_and(|steps| *steps != self.steps);

        if flags & (kReloadComponent | kIoChanged) != 0
            || tables
            || (flags & kLatencyChanged != 0 && self.audio.is_some())
        {
            if self.audio.is_some() {
                self.restart();
            }
        } else if flags & kLatencyChanged != 0 {
            self.notify(Notice::LatencyChanged {
                frames: self.instance.latency(),
            });
        }

        if flags & (kParamValuesChanged | kParamTitlesChanged) != 0 {
            if self.editor.is_some() && flags & kParamValuesChanged != 0 {
                self.notify(Notice::StateDirty);
            }

            self.steps = self.instance.steps();
            let params = self.instance.params();
            let values = self.params();

            self.notify(Notice::ParamsRescanned { params, values });
        }
    }

    fn serve_audio(&mut self) {
        let Some(audio) = self.audio.as_mut() else {
            return;
        };
        let changes: Vec<(ParamID, f64)> =
            std::iter::from_fn(|| audio.params_out.pop().ok()).collect();
        let tail = audio.status.tail.load(Ordering::Acquire);
        let errors = audio.status.errors.load(Ordering::Relaxed);
        let thread = audio.status.thread.load(Ordering::Acquire);

        self.apply_plugin_changes(changes);

        if tail != self.reported_tail && tail != TAIL_UNKNOWN {
            self.reported_tail = tail;
            self.notify(Notice::Tail { frames: tail });
        }

        if thread != 0 && thread != self.reported_thread {
            self.reported_thread = thread;
            self.notify(Notice::AudioThread { tid: thread });
        }

        if errors != self.reported_errors {
            self.reported_errors = errors;
            self.notify(Notice::Log {
                severity: "error".into(),
                message: format!("the plugin failed {errors} blocks so far (played as silence)"),
            });
        }
    }
}

impl Hosted for Vst3Plugin {
    fn loaded(&mut self) -> LoadedInfo {
        LoadedInfo {
            latency: self.instance.latency(),
            params: self.instance.params(),
            name: self.name.clone(),
            vendor: self.vendor.clone(),
        }
    }

    fn keyswitches(&mut self) -> Vec<KeyswitchInfo> {
        self.instance.keyswitches()
    }

    fn activate(&mut self) -> Result<(), String> {
        if self.audio.is_some() {
            return Ok(());
        }

        let layout = self.prepare_buses()?;

        self.setup_processing()?;
        self.steps = self.instance.steps();
        self.warm_up_editor();

        // SAFETY: a main-thread call after setup.
        if unsafe { self.instance.component.setActive(1) } != kResultOk {
            return Err("the plugin refused to activate".into());
        }

        let consumer = self.consumer.take().ok_or("the ring is in use")?;
        let mut audio = match AudioThread::start(self.setup(layout), consumer) {
            Ok(audio) => audio,
            Err(error) => {
                // SAFETY: as above.
                unsafe {
                    self.instance.component.setActive(0);
                }

                return Err(error.to_string());
            }
        };

        for (id, value) in std::mem::take(&mut self.pending) {
            let _ = audio.params_in.push((id, value));
        }

        self.audio = Some(audio);
        self.waker.wake();

        Ok(())
    }

    fn deactivate(&mut self) -> Result<(), String> {
        let Some(audio) = self.audio.take() else {
            return Ok(());
        };

        audio.request_stop();
        self.waker.wake();

        let finished = audio.join()?;

        self.consumer = Some(finished.consumer);

        // SAFETY: a main-thread call after the audio thread stopped.
        unsafe {
            self.instance.component.setActive(0);
        }

        match finished.error {
            Some(error) => Err(error.into()),
            None => Ok(()),
        }
    }

    fn set_offline(&mut self, offline: bool) -> Result<(), String> {
        if self.offline == offline {
            return Ok(());
        }

        self.offline = offline;

        if self.audio.is_some() {
            self.deactivate()?;
            self.activate()?;
        }

        Ok(())
    }

    fn set_state(&mut self, state: &[u8]) -> Result<(), String> {
        self.ensure_setup()?;
        self.pending.clear();
        self.instance.set_chunks(&Chunks::decode(state)?)
    }

    fn get_state(&mut self) -> Result<Option<Vec<u8>>, String> {
        self.flush_pending()?;
        self.settle();

        Ok(Some(self.instance.chunks()?.encode()))
    }

    fn load_state_file(&mut self, bytes: &[u8]) -> Result<(), String> {
        self.ensure_setup()?;
        self.pending.clear();
        self.instance
            .set_chunks(&Chunks {
                component: bytes.to_vec(),
                controller: Vec::new(),
            })
            .map_err(|_| "the plugin refused the preset".to_string())
    }

    fn load_preset(&mut self, file: Option<&str>, key: Option<&str>) -> Result<(), String> {
        let Some(file) = file else {
            return self.load_program(key.ok_or("the preset names no file or program")?);
        };
        let size = std::fs::metadata(file)
            .map_err(|error| format!("cannot read the preset: {error}"))?
            .len();

        if size > PRESET_LIMIT {
            return Err("the preset file is too large".into());
        }

        let bytes =
            std::fs::read(file).map_err(|error| format!("cannot read the preset: {error}"))?;
        let preset = VstPreset::parse(&bytes)?;

        if !preset.class_id.eq_ignore_ascii_case(&self.class_id) {
            return Err("the preset belongs to another plugin".into());
        }

        self.ensure_setup()?;
        self.pending.clear();
        self.instance.set_chunks(&preset.chunks)
    }

    fn set_param(&mut self, id: u32, value: f64) -> Result<(), String> {
        let value = normalized(value, self.step_count(id));

        self.instance.set_normalized(id, value);
        self.queue(id, value)
    }

    fn params(&mut self) -> Vec<ParamValue> {
        self.steps
            .iter()
            .map(|(id, steps)| ParamValue {
                id: *id,
                value: plain(self.instance.normalized(*id), f64::from(*steps)),
            })
            .collect()
    }

    fn param_to_text(&mut self, id: u32, value: f64) -> Option<String> {
        self.instance
            .value_text(id, normalized(value, self.step_count(id)))
    }

    fn param_from_text(&mut self, id: u32, text: &str) -> Option<f64> {
        let normalized = self.instance.value_from_text(id, text)?;

        Some(plain(normalized, f64::from(self.step_count(id))))
    }

    fn describe_params(&mut self) -> Vec<ParamInfo> {
        self.instance.params()
    }

    fn info(&mut self) -> (u32, Option<u32>) {
        let tail = self
            .audio
            .as_ref()
            .map(|audio| audio.status.tail.load(Ordering::Acquire))
            .filter(|tail| *tail != TAIL_UNKNOWN);

        (self.instance.latency(), tail)
    }

    fn reset(&mut self) {
        if let Some(audio) = &self.audio {
            audio.reset.store(true, Ordering::Release);
            self.waker.wake();
        }
    }

    fn open_gui(&mut self, title: &str) -> Result<bool, String> {
        let controller = self
            .instance
            .controller
            .as_ref()
            .ok_or("the plugin has no editor; use its parameters in the Sound drawer")?;

        self.editor = Some(editor::open(controller, title)?);

        Ok(false)
    }

    fn close_gui(&mut self) {
        if let Some(editor) = self.editor.take() {
            editor::close(editor);
        }
    }

    fn service(&mut self) {
        if let Some(open) = self.editor.as_mut() {
            if let EditorEvent::Closed = editor::service(open) {
                self.close_gui();
                self.notify(Notice::GuiClosed);
            }
        }

        self.serve_handler();
        self.serve_audio();
    }
}

impl Drop for Vst3Plugin {
    fn drop(&mut self) {
        self.close_gui();
        let _ = self.deactivate();
    }
}

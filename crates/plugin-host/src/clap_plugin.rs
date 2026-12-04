use std::path::Path;
use std::sync::atomic::Ordering;
use std::sync::mpsc::SyncSender;

use clack_extensions::params::PluginParams;
use clack_extensions::preset_discovery::prelude::Location;
use clack_extensions::preset_discovery::PluginPresetLoad;
use clack_extensions::render::{PluginRender, RenderMode};
use clack_extensions::state::PluginState;
use clack_extensions::timer::PluginTimer;
use clack_host::prelude::*;
use nodaw_plugin_ipc::control::{Notice, ParamInfo, ParamPage, ParamValue, PortInfo};
use nodaw_plugin_ipc::ring::{RingConsumer, RingWaker};

use crate::audio::{AudioExtensions, AudioThread, Layout, TAIL_UNKNOWN};
use crate::events::NoteTarget;
use crate::handlers::{severity_name, AudioProcessor, SidecarHost};
use crate::hosted::{Hosted, LoadedInfo};
use crate::instance;
use crate::param_cookies::ParamCookies;

pub struct Load<'a> {
    pub path: &'a Path,
    pub plugin_id: &'a str,
    pub sample_rate: f64,
    pub max_block: u32,
    pub ring: &'a Path,
    pub notices: &'a SyncSender<Notice>,
}

pub struct ClapPlugin {
    // Declared before `_entry`: the instance must drop before its library.
    instance: PluginInstance<SidecarHost>,
    _entry: PluginEntry,
    consumer: Option<RingConsumer>,
    waker: RingWaker,
    sample_rate: f64,
    max_block: u32,
    audio: Option<AudioThread>,
    reported_tail: u32,
    reported_thread: i32,
    reported_errors: u32,
    editor: Option<crate::editor::Editor>,
    name: String,
    vendor: String,
}

impl ClapPlugin {
    pub fn load(load: &Load) -> Result<Self, String> {
        let consumer = RingConsumer::open(load.ring)
            .map_err(|error| format!("cannot open the ring: {error}"))?;
        let waker = consumer
            .waker()
            .map_err(|error| format!("cannot open the ring: {error}"))?;
        let entry = instance::load_entry(load.path)?;
        let mut plugin = instance::instantiate(&entry, load.plugin_id, load.notices.clone())?;
        let (name, vendor) = instance::identity(&entry, load.plugin_id);

        if instance::ports(&mut plugin, false).is_empty() {
            return Err("the plugin has no audio output".into());
        }

        Ok(Self {
            instance: plugin,
            _entry: entry,
            consumer: Some(consumer),
            waker,
            sample_rate: load.sample_rate,
            max_block: load.max_block,
            audio: None,
            reported_tail: TAIL_UNKNOWN,
            reported_thread: 0,
            reported_errors: 0,
            editor: None,
            name,
            vendor,
        })
    }
}

impl Hosted for ClapPlugin {
    fn loaded(&mut self) -> LoadedInfo {
        LoadedInfo {
            // CLAP latency is known only after activation (Surge reports an earlier query as a host error).
            latency: 0,
            params: instance::params(&mut self.instance),
            name: self.name.clone(),
            vendor: self.vendor.clone(),
        }
    }

    fn activate(&mut self) -> Result<(), String> {
        activate(self)
    }

    fn deactivate(&mut self) -> Result<(), String> {
        deactivate(self)
    }

    fn set_offline(&mut self, offline: bool) -> Result<(), String> {
        set_offline(self, offline)
    }

    fn set_state(&mut self, state: &[u8]) -> Result<(), String> {
        set_state(self, state)
    }

    fn get_state(&mut self) -> Result<Option<Vec<u8>>, String> {
        get_state(self)
    }

    fn load_preset(&mut self, file: Option<&str>, key: Option<&str>) -> Result<(), String> {
        load_preset(self, file, key)
    }

    fn load_state_file(&mut self, bytes: &[u8]) -> Result<(), String> {
        set_state(self, bytes).map_err(|_| "the plugin refused the preset".to_string())
    }

    fn set_param(&mut self, id: u32, value: f64) -> Result<(), String> {
        set_param(self, id, value)
    }

    fn params(&mut self) -> Vec<ParamValue> {
        get_params(self)
    }

    fn describe_params(&mut self) -> Vec<ParamInfo> {
        instance::params(&mut self.instance)
    }

    fn param_pages(&mut self) -> Vec<ParamPage> {
        instance::pages(&mut self.instance)
    }

    fn param_from_text(&mut self, id: u32, text: &str) -> Option<f64> {
        instance::param_from_text(&mut self.instance, id, text)
    }

    fn param_to_text(&mut self, id: u32, value: f64) -> Option<String> {
        instance::param_to_text(&mut self.instance, id, value)
    }

    fn info(&mut self) -> (u32, Option<u32>) {
        let tail = self
            .audio
            .as_ref()
            .map(|audio| audio.status.tail.load(Ordering::Acquire))
            .filter(|tail| *tail != TAIL_UNKNOWN);

        (instance::latency(&mut self.instance), tail)
    }

    fn reset(&mut self) {
        if let Some(audio) = &self.audio {
            audio.reset.store(true, Ordering::Release);
            self.waker.wake();
        }
    }

    fn open_gui(&mut self, title: &str) -> Result<bool, String> {
        let editor = crate::editor::open(&mut self.instance, title)?;
        let floating = editor.floating();

        self.editor = Some(editor);

        Ok(floating)
    }

    fn close_gui(&mut self) {
        close_editor(self);
    }

    fn service(&mut self) {
        service(self);
    }
}

fn layout(instance: &mut PluginInstance<SidecarHost>) -> Result<Layout, String> {
    let inputs = instance::ports(instance, true);
    let outputs = instance::ports(instance, false);
    let main = |ports: &[PortInfo]| {
        ports
            .iter()
            .position(|port| port.main)
            .or((!ports.is_empty()).then_some(0))
    };

    if outputs.is_empty() {
        return Err("the plugin has no audio output".into());
    }

    Ok(Layout {
        inputs: inputs.iter().map(|port| port.channels).collect(),
        main_input: main(&inputs),
        outputs: outputs.iter().map(|port| port.channels).collect(),
        main_output: main(&outputs).unwrap_or(0),
        notes: NoteTarget::choose(&instance::note_inputs(instance)),
    })
}

fn activate(loaded: &mut ClapPlugin) -> Result<(), String> {
    if loaded.audio.is_some() {
        return Ok(());
    }

    let layout = layout(&mut loaded.instance)?;
    let config = PluginAudioConfiguration {
        sample_rate: loaded.sample_rate,
        min_frames_count: 1,
        max_frames_count: loaded.max_block,
    };
    let processor = loaded
        .instance
        .activate(|shared, _| AudioProcessor::new(shared), config)
        .map_err(|error| format!("activate: {error}"))?;
    let consumer = loaded.consumer.take().ok_or("the ring is in use")?;
    let cookies = ParamCookies::read(&mut loaded.instance);
    let handle = loaded.instance.plugin_handle();
    let extensions = AudioExtensions {
        tail: handle.get_extension(),
        params: handle.get_extension(),
        cookies,
        sample_rate: loaded.sample_rate,
    };

    loaded.audio = Some(
        AudioThread::start(processor, consumer, layout, extensions)
            .map_err(|error| error.to_string())?,
    );

    Ok(())
}

fn deactivate(loaded: &mut ClapPlugin) -> Result<(), String> {
    let Some(audio) = loaded.audio.take() else {
        return Ok(());
    };

    audio.request_stop();
    loaded.waker.wake();

    let finished = audio.join()?;

    loaded.consumer = Some(finished.consumer);
    loaded.instance.deactivate(finished.processor);

    match finished.error {
        Some(error) => Err(error.into()),
        None => Ok(()),
    }
}

fn set_offline(loaded: &mut ClapPlugin, offline: bool) -> Result<(), String> {
    let handle = loaded.instance.plugin_handle();
    let Some(render) = handle.get_extension::<PluginRender>() else {
        return Ok(());
    };
    let mode = if offline {
        RenderMode::Offline
    } else {
        RenderMode::Realtime
    };

    render
        .set(&handle, mode)
        .map_err(|_| "the plugin refused the render mode".to_string())
}

fn set_state(loaded: &mut ClapPlugin, bytes: &[u8]) -> Result<(), String> {
    let handle = loaded.instance.plugin_handle();
    let extension = handle
        .get_extension::<PluginState>()
        .ok_or("the plugin has no state")?;

    extension
        .load(&handle, &mut &bytes[..])
        .map_err(|error| format!("the plugin refused its state: {error}"))
}

fn get_state(loaded: &mut ClapPlugin) -> Result<Option<Vec<u8>>, String> {
    let handle = loaded.instance.plugin_handle();
    let Some(extension) = handle.get_extension::<PluginState>() else {
        return Ok(None);
    };
    let mut bytes = Vec::new();

    extension
        .save(&handle, &mut bytes)
        .map_err(|error| format!("the plugin could not save its state: {error}"))?;

    Ok(Some(bytes))
}

fn load_preset(
    loaded: &mut ClapPlugin,
    file: Option<&str>,
    key: Option<&str>,
) -> Result<(), String> {
    let handle = loaded.instance.plugin_handle();
    let extension = handle
        .get_extension::<PluginPresetLoad>()
        .ok_or("the plugin cannot load presets")?;
    let path = file
        .map(std::ffi::CString::new)
        .transpose()
        .map_err(|error| error.to_string())?;
    let key = key
        .map(std::ffi::CString::new)
        .transpose()
        .map_err(|error| error.to_string())?;
    let location = match &path {
        Some(path) => Location::File { path },
        None => Location::Plugin,
    };

    extension
        .load_from_location(&handle, location, key.as_deref())
        .map_err(|_| "the plugin refused the preset".to_string())
}

fn set_param(loaded: &mut ClapPlugin, id: u32, value: f64) -> Result<(), String> {
    if let Some(audio) = loaded.audio.as_mut() {
        audio
            .params_in
            .push((id, value))
            .map_err(|_| "too many parameter changes queued".to_string())?;
        loaded.waker.wake();

        return Ok(());
    }

    let mut events = EventBuffer::with_capacity(1);

    events.push(&ParamCookies::read(&mut loaded.instance).event(0, id, value));
    flush_inactive(loaded, &events)
}

fn flush_inactive(loaded: &mut ClapPlugin, input: &EventBuffer) -> Result<(), String> {
    let extension = loaded
        .instance
        .plugin_handle()
        .get_extension::<PluginParams>()
        .ok_or("the plugin has no parameters")?;
    let mut handle = loaded
        .instance
        .inactive_plugin_handle()
        .ok_or("the plugin is active")?;
    let mut output = EventBuffer::new();

    extension.flush(&mut handle, &input.as_input(), &mut output.as_output());

    for event in output.iter() {
        if let Some(clack_host::events::spaces::CoreEventSpace::ParamValue(change)) =
            event.as_core_event()
        {
            if let Some(id) = change.param_id() {
                let notice = Notice::ParamChanged {
                    id: id.get(),
                    value: change.value(),
                };

                loaded
                    .instance
                    .access_shared_handler(|shared| shared.notify(notice));
            }
        }
    }

    Ok(())
}

fn get_params(loaded: &mut ClapPlugin) -> Vec<ParamValue> {
    let ids: Vec<u32> = instance::params(&mut loaded.instance)
        .iter()
        .map(|param| param.id)
        .collect();
    let handle = loaded.instance.plugin_handle();
    let Some(extension) = handle.get_extension::<PluginParams>() else {
        return Vec::new();
    };

    ids.into_iter()
        .filter_map(|id| {
            extension
                .get_value(&handle, ClapId::new(id))
                .map(|value| ParamValue { id, value })
        })
        .collect()
}

fn service(loaded: &mut ClapPlugin) {
    let (callback, flush, latency, restart, rescanned) =
        loaded.instance.access_shared_handler(|shared| {
            (
                shared.callback_requested.swap(false, Ordering::AcqRel),
                loaded_flag(&shared.flush_requested, loaded.audio.is_none()),
                loaded_flag(&shared.latency_changed, loaded.audio.is_some()),
                shared.restart_requested.swap(false, Ordering::AcqRel),
                shared.params_rescanned.swap(false, Ordering::AcqRel),
            )
        });

    if callback {
        loaded.instance.call_on_main_thread_callback();
    }

    run_timers(loaded);
    #[cfg(unix)]
    crate::editor::serve_fds(&mut loaded.instance);
    serve_editor(loaded);

    if flush {
        let _ = flush_inactive(loaded, &EventBuffer::new());
    }

    if restart && loaded.audio.is_some() {
        restart_plugin(loaded);
    }

    if latency {
        let frames = instance::latency(&mut loaded.instance);

        notify(loaded, Notice::LatencyChanged { frames });
    }

    if rescanned {
        let params = instance::params(&mut loaded.instance);
        let values = get_params(loaded);

        notify(loaded, Notice::ParamsRescanned { params, values });
    }

    forward_logs(loaded);
    forward_audio(loaded);
}

fn loaded_flag(flag: &std::sync::atomic::AtomicBool, take: bool) -> bool {
    take && flag.swap(false, Ordering::AcqRel)
}

fn notify(loaded: &mut ClapPlugin, notice: Notice) {
    loaded
        .instance
        .access_shared_handler(|shared| shared.notify(notice));
}

fn close_editor(loaded: &mut ClapPlugin) {
    if let Some(editor) = loaded.editor.take() {
        crate::editor::close(&mut loaded.instance, editor);
    }
}

fn serve_editor(loaded: &mut ClapPlugin) {
    let Some(editor) = loaded.editor.as_mut() else {
        return;
    };

    if let crate::editor::EditorEvent::Closed = crate::editor::service(&mut loaded.instance, editor)
    {
        close_editor(loaded);
        notify(loaded, Notice::GuiClosed);
    }
}

fn run_timers(loaded: &mut ClapPlugin) {
    let due = loaded.instance.access_handler(|main| main.due_timers());

    if due.is_empty() {
        return;
    }

    let handle = loaded.instance.plugin_handle();

    if let Some(timer) = handle.get_extension::<PluginTimer>() {
        for id in due {
            timer.on_timer(&handle, id);
        }
    }
}

fn restart_plugin(loaded: &mut ClapPlugin) {
    let restarted = deactivate(loaded).and_then(|_| activate(loaded));
    let notice = match restarted {
        Ok(()) => Notice::Restarted {
            latency: instance::latency(&mut loaded.instance),
        },
        Err(message) => Notice::Log {
            severity: "error".into(),
            message: format!("restart failed: {message}"),
        },
    };

    notify(loaded, notice);
}

fn forward_logs(loaded: &mut ClapPlugin) {
    let mut lines = Vec::new();
    let dropped = loaded.instance.access_shared_handler(|shared| {
        shared.logs.drain(|severity, message| {
            lines.push(Notice::Log {
                severity: severity_name(severity).into(),
                message: message.into(),
            })
        });

        shared.logs.take_dropped()
    });

    if dropped > 0 {
        lines.push(Notice::Log {
            severity: "warning".into(),
            message: format!("{dropped} plugin log lines dropped"),
        });
    }

    for line in lines {
        notify(loaded, line);
    }
}

fn forward_audio(loaded: &mut ClapPlugin) {
    let Some(audio) = loaded.audio.as_mut() else {
        return;
    };
    let mut changes = std::collections::BTreeMap::new();

    while let Ok((id, value)) = audio.params_out.pop() {
        changes.insert(id, value);
    }

    let mut notices: Vec<Notice> = changes
        .into_iter()
        .map(|(id, value)| Notice::ParamChanged { id, value })
        .collect();

    let tail = audio.status.tail.load(Ordering::Acquire);

    if tail != loaded.reported_tail && tail != TAIL_UNKNOWN {
        loaded.reported_tail = tail;
        notices.push(Notice::Tail { frames: tail });
    }

    let thread = audio.status.thread.load(Ordering::Acquire);

    if thread != 0 && thread != loaded.reported_thread {
        loaded.reported_thread = thread;
        notices.push(Notice::AudioThread { tid: thread });
    }

    let errors = audio.status.errors.load(Ordering::Relaxed);

    if errors != loaded.reported_errors {
        loaded.reported_errors = errors;
        notices.push(Notice::Log {
            severity: "error".into(),
            message: format!("the plugin failed {errors} blocks so far (played as silence)"),
        });
    }

    for notice in notices {
        notify(loaded, notice);
    }
}

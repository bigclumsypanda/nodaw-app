use std::ffi::CString;
use std::path::Path;
use std::sync::mpsc::SyncSender;

use clack_extensions::audio_ports::{AudioPortFlags, AudioPortInfoBuffer, PluginAudioPorts};
use clack_extensions::latency::PluginLatency;
use clack_extensions::note_ports::{
    NoteDialect as ClapDialect, NoteDialects, NotePortInfoBuffer, PluginNotePorts,
};
use clack_extensions::params::{ParamInfoBuffer, ParamInfoFlags, PluginParams};
use clack_extensions::remote_controls::{PluginRemoteControls, RemoteControlsPageBuffer};
use clack_host::prelude::*;
use nodaw_plugin_ipc::control::{
    NoteDialect, NotePortInfo, Notice, ParamInfo, ParamPage, PortInfo,
};

use crate::handlers::{MainThread, Shared, SidecarHost};

pub fn host_info() -> HostInfo {
    HostInfo::new(
        "NoDAW",
        "NoDAW",
        "https://nodaw.app",
        env!("CARGO_PKG_VERSION"),
    )
    .expect("static host info")
}

pub fn load_entry(path: &Path) -> Result<PluginEntry, String> {
    // SAFETY: loading a plugin executes arbitrary native code; that is what
    // this helper process exists to contain.
    let entry = unsafe { PluginEntry::load(path) }
        .map_err(|error| format!("cannot load {}: {error}", path.display()))?;

    crate::module_pin::pin(path);

    Ok(entry)
}

pub fn identity(entry: &PluginEntry, plugin_id: &str) -> (String, String) {
    let text = |value: Option<&std::ffi::CStr>| {
        value
            .map(|value| value.to_string_lossy().into_owned())
            .unwrap_or_default()
    };

    entry
        .get_plugin_factory()
        .and_then(|factory| {
            factory.plugin_descriptors().find(|descriptor| {
                descriptor
                    .id()
                    .is_some_and(|id| id.to_string_lossy() == plugin_id)
            })
        })
        .map(|descriptor| (text(descriptor.name()), text(descriptor.vendor())))
        .unwrap_or_default()
}

pub fn instantiate(
    entry: &PluginEntry,
    plugin_id: &str,
    notices: SyncSender<Notice>,
) -> Result<PluginInstance<SidecarHost>, String> {
    let id = CString::new(plugin_id).map_err(|error| error.to_string())?;

    PluginInstance::<SidecarHost>::new(
        move |_| Shared::new(notices),
        |shared| MainThread::new(shared),
        entry,
        &id,
        &host_info(),
    )
    .map_err(|error| format!("cannot create {plugin_id}: {error}"))
}

pub fn ports(instance: &mut PluginInstance<SidecarHost>, is_input: bool) -> Vec<PortInfo> {
    let handle = instance.plugin_handle();
    let Some(extension) = handle.get_extension::<PluginAudioPorts>() else {
        return Vec::new();
    };
    let mut buffer = AudioPortInfoBuffer::new();

    (0..extension.count(&handle, is_input))
        .filter_map(|index| {
            let info = extension.get(&handle, index, is_input, &mut buffer)?;

            Some(PortInfo {
                name: String::from_utf8_lossy(info.name).into_owned(),
                channels: info.channel_count,
                main: info.flags.contains(AudioPortFlags::IS_MAIN),
            })
        })
        .collect()
}

pub fn note_inputs(instance: &mut PluginInstance<SidecarHost>) -> Vec<NotePortInfo> {
    let handle = instance.plugin_handle();
    let Some(extension) = handle.get_extension::<PluginNotePorts>() else {
        return Vec::new();
    };
    let mut buffer = NotePortInfoBuffer::default();

    (0..extension.count(&handle, true))
        .filter_map(|index| {
            let info = extension.get(&handle, index, true, &mut buffer)?;
            let dialects = [
                (NoteDialects::CLAP, NoteDialect::Clap),
                (NoteDialects::MIDI, NoteDialect::Midi),
                (NoteDialects::MIDI_MPE, NoteDialect::MidiMpe),
                (NoteDialects::MIDI2, NoteDialect::Midi2),
            ];

            Some(NotePortInfo {
                name: String::from_utf8_lossy(info.name).into_owned(),
                dialects: dialects
                    .iter()
                    .filter(|(flag, _)| info.supported_dialects.contains(*flag))
                    .map(|(_, dialect)| *dialect)
                    .collect(),
                preferred: info.preferred_dialect.map(|dialect| match dialect {
                    ClapDialect::Clap => NoteDialect::Clap,
                    ClapDialect::Midi => NoteDialect::Midi,
                    ClapDialect::MidiMpe => NoteDialect::MidiMpe,
                    ClapDialect::Midi2 => NoteDialect::Midi2,
                }),
            })
        })
        .collect()
}

pub fn latency(instance: &mut PluginInstance<SidecarHost>) -> u32 {
    let handle = instance.plugin_handle();

    handle
        .get_extension::<PluginLatency>()
        .map(|extension| extension.get(&handle))
        .unwrap_or(0)
}

pub fn params(instance: &mut PluginInstance<SidecarHost>) -> Vec<ParamInfo> {
    let handle = instance.plugin_handle();
    let Some(extension) = handle.get_extension::<PluginParams>() else {
        return Vec::new();
    };
    let mut buffer = ParamInfoBuffer::new();
    let mut text = [0u8; 128];
    let mut params = Vec::new();

    for index in 0..extension.count(&handle) {
        let Some(info) = extension.get_info(&handle, index, &mut buffer) else {
            continue;
        };
        let id = info.id;
        let mut describe = |value: f64| {
            extension
                .value_to_text(&handle, id, value, &mut text)
                .ok()
                .map(|bytes| String::from_utf8_lossy(trim_nul(bytes)).into_owned())
        };
        let samples = [info.min_value, info.default_value, info.max_value]
            .into_iter()
            .filter_map(&mut describe)
            .collect();
        let value = extension
            .get_value(&handle, id)
            .unwrap_or(info.default_value);
        let value_text = describe(value);

        params.push(ParamInfo {
            id: id.get(),
            name: String::from_utf8_lossy(info.name).into_owned(),
            module: String::from_utf8_lossy(info.module).into_owned(),
            min: info.min_value,
            max: info.max_value,
            default: info.default_value,
            stepped: info.flags.contains(ParamInfoFlags::IS_STEPPED),
            enumerated: info.flags.contains(ParamInfoFlags::IS_ENUM),
            hidden: info.flags.contains(ParamInfoFlags::IS_HIDDEN),
            automatable: info.flags.contains(ParamInfoFlags::IS_AUTOMATABLE),
            text: samples,
            value,
            value_text,
            bypass: info.flags.contains(ParamInfoFlags::IS_BYPASS),
        });
    }

    params
}

pub fn pages(instance: &mut PluginInstance<SidecarHost>) -> Vec<ParamPage> {
    let handle = instance.plugin_handle();
    let Some(extension) = handle.get_extension::<PluginRemoteControls>() else {
        return Vec::new();
    };
    let mut buffer = RemoteControlsPageBuffer::new();

    (0..extension.count(&handle).min(32))
        .filter_map(|index| {
            let page = extension.get(&handle, index, &mut buffer)?;

            Some(ParamPage {
                section: String::from_utf8_lossy(trim_nul(page.section_name)).into_owned(),
                name: String::from_utf8_lossy(trim_nul(page.page_name)).into_owned(),
                params: page.param_ids.iter().flatten().map(|id| id.get()).collect(),
            })
        })
        .collect()
}

pub fn param_from_text(
    instance: &mut PluginInstance<SidecarHost>,
    id: u32,
    text: &str,
) -> Option<f64> {
    let handle = instance.plugin_handle();
    let extension = handle.get_extension::<PluginParams>()?;
    let text = CString::new(text).ok()?;

    extension
        .text_to_value(&handle, ClapId::new(id), &text)
        .filter(|value| value.is_finite())
}

pub fn param_to_text(
    instance: &mut PluginInstance<SidecarHost>,
    id: u32,
    value: f64,
) -> Option<String> {
    let handle = instance.plugin_handle();
    let extension = handle.get_extension::<PluginParams>()?;
    let mut text = [0u8; 128];

    extension
        .value_to_text(&handle, ClapId::new(id), value, &mut text)
        .ok()
        .map(|bytes| String::from_utf8_lossy(trim_nul(bytes)).into_owned())
        .filter(|text| !text.is_empty())
}

fn trim_nul(bytes: &[u8]) -> &[u8] {
    let end = bytes
        .iter()
        .position(|byte| *byte == 0)
        .unwrap_or(bytes.len());

    &bytes[..end]
}

use std::ffi::{CStr, CString};
use std::path::{Path, PathBuf};
use std::sync::mpsc::sync_channel;

use clack_extensions::preset_discovery::prelude::*;
use clack_host::prelude::*;
use nodaw_plugin_ipc::control::{PluginInfo, PluginKind, PresetInfo, ScanReport};

use crate::instance;

const MAX_PRESET_FILES: usize = 4_000;
const MAX_PRESETS: usize = 10_000;

pub fn scan(path: &Path) -> Result<ScanReport, String> {
    if crate::session::is_vst3(path) {
        return crate::vst3::scan(path);
    }

    let entry = instance::load_entry(path)?;
    let factory = entry
        .get_plugin_factory()
        .ok_or("the file has no plugin factory")?;
    let descriptors: Vec<(String, String, String, String, Vec<String>)> = factory
        .plugin_descriptors()
        .filter_map(|descriptor| {
            let text = |value: Option<&CStr>| {
                value
                    .map(|value| value.to_string_lossy().into_owned())
                    .unwrap_or_default()
            };

            Some((
                descriptor.id()?.to_string_lossy().into_owned(),
                text(descriptor.name()),
                text(descriptor.vendor()),
                text(descriptor.version()),
                descriptor
                    .features()
                    .map(|feature| feature.to_string_lossy().into_owned())
                    .collect(),
            ))
        })
        .collect();
    // Presets before any instance: a provider initialized while an instance's engine tears down crashes (sforzando).
    let (mut presets, mut preset_folders) = presets(&entry);
    let plugins: Vec<PluginInfo> = descriptors
        .into_iter()
        .map(|(id, name, vendor, version, features)| {
            describe(&entry, id, name, vendor, version, features)
        })
        .collect();

    if let [only] = plugins.as_slice() {
        presets
            .iter_mut()
            .filter(|preset| preset.plugin_ids.is_empty())
            .for_each(|preset| preset.plugin_ids.push(only.id.clone()));
    }

    presets.extend(crate::vendor_presets::presets(&plugins));
    presets.truncate(MAX_PRESETS);
    crate::preset_files::stamp_all(&mut presets);
    preset_folders.extend(crate::vendor_presets::folders(&plugins));
    std::mem::forget(entry);

    Ok(ScanReport {
        path: path.to_string_lossy().into_owned(),
        plugins,
        presets,
        error: None,
        bridge: None,
        preset_folders,
    })
}

fn describe(
    entry: &PluginEntry,
    id: String,
    name: String,
    vendor: String,
    version: String,
    features: Vec<String>,
) -> PluginInfo {
    let kind = if features.iter().any(|feature| feature == "instrument") {
        PluginKind::Instrument
    } else if features.iter().any(|feature| feature == "note-effect") {
        PluginKind::NoteEffect
    } else if features.iter().any(|feature| feature == "audio-effect") {
        PluginKind::Effect
    } else {
        PluginKind::Other
    };
    let mut info = PluginInfo {
        id,
        format: nodaw_plugin_ipc::control::PluginFormat::Clap,
        name,
        vendor,
        version,
        features,
        kind,
        audio_inputs: Vec::new(),
        audio_outputs: Vec::new(),
        note_inputs: Vec::new(),
        params: Vec::new(),
        error: None,
    };
    let (notices, _ignored) = sync_channel(nodaw_plugin_ipc::control::NOTICE_QUEUE);

    match instance::instantiate(entry, &info.id, notices) {
        Ok(mut plugin) => {
            info.audio_inputs = instance::ports(&mut plugin, true);
            info.audio_outputs = instance::ports(&mut plugin, false);
            info.note_inputs = instance::note_inputs(&mut plugin);
            info.params = instance::params(&mut plugin);
        }
        Err(error) => info.error = Some(error),
    }

    info
}

#[derive(Default)]
struct Locations {
    extensions: Vec<String>,
    plugin: bool,
    paths: Vec<PathBuf>,
}

impl IndexerImpl for Locations {
    fn declare_filetype(&mut self, file_type: FileType) -> Result<(), HostError> {
        if let Some(extension) = file_type.file_extension {
            self.extensions
                .push(extension.to_string_lossy().into_owned());
        }

        Ok(())
    }

    fn declare_location(&mut self, location: LocationInfo) -> Result<(), HostError> {
        match location.location {
            Location::Plugin => self.plugin = true,
            Location::File { path } => self
                .paths
                .push(PathBuf::from(path.to_string_lossy().into_owned())),
        }

        Ok(())
    }

    fn declare_soundpack(&mut self, _soundpack: Soundpack) -> Result<(), HostError> {
        Ok(())
    }
}

#[derive(Default)]
struct Presets {
    file: Option<String>,
    found: Vec<PresetInfo>,
}

const MAX_TAGS: usize = 16;

fn bounded(text: &CStr) -> String {
    text.to_string_lossy().chars().take(256).collect()
}

impl MetadataReceiverImpl for Presets {
    fn on_error(&mut self, _code: i32, _message: Option<&CStr>) {}

    fn begin_preset(
        &mut self,
        name: Option<&CStr>,
        load_key: Option<&CStr>,
    ) -> Result<(), HostError> {
        if self.found.len() < MAX_PRESETS {
            self.found.push(PresetInfo {
                name: name
                    .map(|name| name.to_string_lossy().into_owned())
                    .unwrap_or_default(),
                file: self.file.clone(),
                key: load_key.map(|key| key.to_string_lossy().into_owned()),
                plugin_ids: Vec::new(),
                features: Vec::new(),
                creators: Vec::new(),
                description: None,
                file_stamp: None,
            });
        }

        Ok(())
    }

    fn add_plugin_id(&mut self, plugin_id: UniversalPluginId) {
        if let Some(preset) = self.found.last_mut() {
            preset
                .plugin_ids
                .push(plugin_id.id.to_string_lossy().into_owned());
        }
    }

    fn set_soundpack_id(&mut self, _id: &CStr) {}
    fn set_flags(&mut self, _flags: Flags) {}
    fn add_creator(&mut self, creator: &CStr) {
        if let Some(preset) = self
            .found
            .last_mut()
            .filter(|preset| preset.creators.len() < MAX_TAGS)
        {
            preset.creators.push(bounded(creator));
        }
    }

    fn set_description(&mut self, description: &CStr) {
        if let Some(preset) = self.found.last_mut() {
            preset.description = Some(bounded(description));
        }
    }
    fn set_timestamps(&mut self, _creation: Option<Timestamp>, _modification: Option<Timestamp>) {}
    fn add_feature(&mut self, feature: &CStr) {
        if let Some(preset) = self
            .found
            .last_mut()
            .filter(|preset| preset.features.len() < MAX_TAGS)
        {
            preset.features.push(bounded(feature));
        }
    }
    fn add_extra_info(&mut self, _key: &CStr, _value: &CStr) {}
}

fn presets(entry: &PluginEntry) -> (Vec<PresetInfo>, Vec<String>) {
    let Some(factory) = entry.get_factory::<PresetDiscoveryFactory>() else {
        return (Vec::new(), Vec::new());
    };
    let ids: Vec<CString> = factory
        .provider_descriptors()
        .filter_map(|descriptor| descriptor.id().map(CStr::to_owned))
        .collect();
    let info = instance::host_info();
    let mut receiver = Presets::default();
    let mut folders = Vec::new();

    for id in ids {
        let Ok(mut provider) = Provider::instantiate(Locations::default(), entry, &id, &info)
        else {
            continue;
        };
        let (plugin, paths, extensions) = {
            let locations = provider.indexer();

            (
                locations.plugin,
                locations.paths.clone(),
                locations.extensions.clone(),
            )
        };

        folders.extend(paths.iter().map(|path| path.to_string_lossy().into_owned()));

        if plugin {
            receiver.file = None;
            provider.get_metadata(Location::Plugin, &mut receiver);
        }

        for file in paths
            .iter()
            .flat_map(|path| preset_files(path, &extensions))
        {
            let Ok(path) = CString::new(file.to_string_lossy().as_bytes()) else {
                continue;
            };

            receiver.file = Some(file.to_string_lossy().into_owned());
            provider.get_metadata(Location::File { path: &path }, &mut receiver);
        }
    }

    (receiver.found, folders)
}

fn preset_files(root: &Path, extensions: &[String]) -> Vec<PathBuf> {
    crate::preset_files::under(
        root,
        |path| crate::preset_files::has_extension(path, extensions),
        MAX_PRESET_FILES,
    )
}

use std::path::Path;

use nodaw_plugin_ipc::control::{
    NoteDialect, NotePortInfo, PluginFormat, PluginInfo, PluginKind, PortInfo, ScanReport,
};
use vst3::Steinberg::{
    kResultOk, IPluginFactory2Trait, IPluginFactoryTrait, PClassInfo2, PFactoryInfo, TUID,
};

use super::instance::{audio_classes, Instance};
use super::module::Module;
use super::presets::{preset_roots, presets};
use super::{c_text, uid_string, ID_PREFIX};

const MAX_PRESETS: usize = 10_000;

pub fn scan(path: &Path) -> Result<ScanReport, String> {
    let module = Module::load(path)?;
    let roots = preset_roots();
    let factory_vendor = factory_vendor(&module);
    let mut plugins = Vec::new();
    let mut found = Vec::new();

    for (class, name) in audio_classes(&module) {
        let details = class_details(&module, &class);
        let vendor = details
            .as_ref()
            .map(|details| details.0.clone())
            .filter(|vendor| !vendor.is_empty())
            .unwrap_or_else(|| factory_vendor.clone());
        let (_, version, categories) = details.unwrap_or_default();
        let mut info = PluginInfo {
            id: format!("{ID_PREFIX}{}", uid_string(&class)),
            format: PluginFormat::Vst3,
            name: name.clone(),
            vendor: vendor.clone(),
            version,
            features: categories
                .iter()
                .map(|category| category.to_lowercase())
                .collect(),
            kind: kind(&categories),
            audio_inputs: Vec::new(),
            audio_outputs: Vec::new(),
            note_inputs: Vec::new(),
            params: Vec::new(),
            error: None,
        };

        match Instance::create(&module, &class) {
            Ok(instance) => {
                let ports = |input: bool| -> Vec<PortInfo> {
                    instance
                        .audio_buses(input)
                        .into_iter()
                        .map(|bus| PortInfo {
                            name: bus.name,
                            channels: bus.channels,
                            main: bus.main,
                        })
                        .collect()
                };

                info.audio_inputs = ports(true);
                info.audio_outputs = ports(false);
                info.note_inputs = instance
                    .event_inputs()
                    .into_iter()
                    .map(|bus| NotePortInfo {
                        name: bus.name,
                        dialects: vec![NoteDialect::Midi],
                        preferred: Some(NoteDialect::Midi),
                    })
                    .collect();
                info.params = instance.params();

                if info.kind == PluginKind::Other
                    && !info.note_inputs.is_empty()
                    && info.audio_inputs.is_empty()
                {
                    info.kind = PluginKind::Instrument;
                }

                if found.len() < MAX_PRESETS {
                    found.extend(presets(
                        &info.id,
                        &uid_string(&class),
                        &vendor,
                        &name,
                        &instance.program_lists(),
                        &roots,
                    ));
                }
            }
            Err(error) => info.error = Some(error),
        }

        plugins.push(info);
    }

    found.extend(crate::vendor_presets::presets(&plugins));
    found.truncate(MAX_PRESETS);
    crate::preset_files::stamp_all(&mut found);

    let preset_folders = roots
        .iter()
        .map(|root| root.to_string_lossy().into_owned())
        .chain(crate::vendor_presets::folders(&plugins))
        .collect();

    std::mem::forget(module);

    Ok(ScanReport {
        path: path.to_string_lossy().into_owned(),
        plugins,
        presets: found,
        error: None,
        bridge: None,
        preset_folders,
    })
}

fn kind(categories: &[String]) -> PluginKind {
    if categories
        .iter()
        .any(|category| category.eq_ignore_ascii_case("instrument"))
    {
        PluginKind::Instrument
    } else if categories
        .iter()
        .any(|category| category.eq_ignore_ascii_case("fx"))
    {
        PluginKind::Effect
    } else {
        PluginKind::Other
    }
}

pub fn identity(module: &Module, class: &TUID) -> (String, String) {
    let name = audio_classes(module)
        .into_iter()
        .find(|(cid, _)| cid == class)
        .map(|(_, name)| name)
        .unwrap_or_default();
    let vendor = class_details(module, class)
        .map(|details| details.0)
        .filter(|vendor| !vendor.is_empty())
        .unwrap_or_else(|| factory_vendor(module));

    (name, vendor)
}

fn factory_vendor(module: &Module) -> String {
    // SAFETY: a plain factory query.
    let mut info: PFactoryInfo = unsafe { std::mem::zeroed() };

    if unsafe { module.factory().getFactoryInfo(&mut info) } == kResultOk {
        c_text(&info.vendor)
    } else {
        String::new()
    }
}

fn class_details(module: &Module, class: &TUID) -> Option<(String, String, Vec<String>)> {
    let factory = module.factory2()?;
    // SAFETY: plain factory queries.
    let count = unsafe { factory.countClasses() }.clamp(0, 1_024);

    (0..count).find_map(|index| {
        // SAFETY: as above.
        let mut info: PClassInfo2 = unsafe { std::mem::zeroed() };

        (unsafe { factory.getClassInfo2(index, &mut info) } == kResultOk && info.cid == *class)
            .then(|| {
                let categories = c_text(&info.subCategories)
                    .split('|')
                    .map(str::trim)
                    .filter(|part| !part.is_empty())
                    .map(str::to_string)
                    .collect();

                (c_text(&info.vendor), c_text(&info.version), categories)
            })
    })
}

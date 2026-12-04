mod fxp;
mod juce;
mod obxf;
mod vendors;

use std::path::Path;

use nodaw_plugin_ipc::control::{PluginInfo, PresetInfo, StateFileFormat, STATE_FILE_LIMIT};

use crate::preset_files;

use vendors::{Metadata, Vendor, VENDORS};

const FILE_LIMIT: usize = 2_000;

pub fn state(format: StateFileFormat, bytes: &[u8]) -> Result<Vec<u8>, String> {
    converted(format, bytes).map_err(|error| format!("cannot read the preset: {error}"))
}

fn converted(format: StateFileFormat, bytes: &[u8]) -> Result<Vec<u8>, String> {
    match format {
        StateFileFormat::Raw => Ok(bytes.to_vec()),
        StateFileFormat::JuceXml => {
            let xml = std::str::from_utf8(bytes).map_err(|_| "it is not text")?;

            Ok(juce::xml_state(xml))
        }
        StateFileFormat::JuceValueTree => Ok(juce::xml_state(&juce::value_tree_xml(bytes)?)),
        StateFileFormat::FxpChunk => Ok(obxf::state(fxp::program(bytes)?.chunk)),
    }
}

pub fn presets(plugins: &[PluginInfo]) -> Vec<PresetInfo> {
    let mut found = Vec::new();

    for vendor in VENDORS {
        let mut groups: Vec<(Vec<std::path::PathBuf>, Vec<String>)> = Vec::new();

        for plugin in plugins.iter().filter(|plugin| vendor.plays(plugin)) {
            let folders = (vendor.folders)(&plugin.name);

            match groups.iter_mut().find(|(known, _)| *known == folders) {
                Some((_, ids)) => ids.push(plugin.id.clone()),
                None => groups.push((folders, vec![plugin.id.clone()])),
            }
        }

        for (folders, ids) in groups {
            found.extend(vendor_presets(vendor, &folders, &ids));
        }
    }

    found
}

pub fn folders(plugins: &[PluginInfo]) -> Vec<String> {
    let mut folders: Vec<String> = Vec::new();
    let all = VENDORS
        .iter()
        .flat_map(|vendor| {
            plugins
                .iter()
                .filter(|plugin| vendor.plays(plugin))
                .flat_map(|plugin| (vendor.folders)(&plugin.name))
        })
        .map(|folder| folder.to_string_lossy().into_owned());

    for folder in all {
        if !folders.contains(&folder) {
            folders.push(folder);
        }
    }

    folders
}

fn vendor_presets(
    vendor: &Vendor,
    folders: &[std::path::PathBuf],
    ids: &[String],
) -> Vec<PresetInfo> {
    let matches = |path: &Path| preset_files::has_extension(path, &[vendor.extension]);
    let mut presets = Vec::new();

    for root in folders {
        let left = FILE_LIMIT.saturating_sub(presets.len());

        for file in preset_files::under(root, matches, left) {
            if let Some(preset) = read(vendor, root, &file, ids) {
                presets.push(preset);
            }
        }
    }

    presets
}

fn read(vendor: &Vendor, root: &Path, file: &Path, ids: &[String]) -> Option<PresetInfo> {
    let size = std::fs::metadata(file).ok()?.len();

    if size == 0 || size > STATE_FILE_LIMIT {
        return None;
    }

    let bytes = std::fs::read(file).ok()?;
    let Metadata {
        name,
        category,
        author,
        description,
    } = (vendor.read)(&bytes)?;
    let name = name.unwrap_or_else(|| {
        file.file_stem()
            .map(|stem| stem.to_string_lossy().into_owned())
            .unwrap_or_default()
    });
    let category = category.or_else(|| {
        (file.parent() != Some(root))
            .then(|| folder_category(file))
            .flatten()
    });

    Some(PresetInfo {
        name,
        file: Some(file.to_string_lossy().into_owned()),
        key: Some(vendor.format.key().to_string()),
        plugin_ids: ids.to_vec(),
        features: category.into_iter().collect(),
        creators: author.into_iter().collect(),
        description,
        file_stamp: None,
    })
}

fn folder_category(file: &Path) -> Option<String> {
    let folder = file.parent()?.file_name()?.to_string_lossy().into_owned();
    let generic = ["presets", "user", "factory presets", "soundbanks"];

    (!generic.contains(&folder.to_lowercase().as_str())).then_some(folder)
}

#[cfg(test)]
mod tests;

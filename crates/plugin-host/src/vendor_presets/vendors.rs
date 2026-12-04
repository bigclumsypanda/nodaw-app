use std::path::PathBuf;

use nodaw_plugin_ipc::control::{PluginFormat, PluginInfo, StateFileFormat};

use super::{fxp, juce};

const TEXT_LIMIT: usize = 256;

pub struct Vendor {
    names: &'static [&'static str],
    only: Option<PluginFormat>,
    pub extension: &'static str,
    pub format: StateFileFormat,
    pub folders: fn(&str) -> Vec<PathBuf>,
    pub read: fn(&[u8]) -> Option<Metadata>,
}

#[derive(Default)]
pub struct Metadata {
    pub name: Option<String>,
    pub category: Option<String>,
    pub author: Option<String>,
    pub description: Option<String>,
}

pub const VENDORS: &[Vendor] = &[
    Vendor {
        names: &["vital"],
        only: None,
        extension: "vital",
        format: StateFileFormat::Raw,
        folders: vital_folders,
        read: vital,
    },
    Vendor {
        names: &["odin2"],
        only: None,
        extension: "odin",
        format: StateFileFormat::JuceValueTree,
        folders: odin_folders,
        read: odin,
    },
    Vendor {
        names: &["talnoisemaker"],
        only: None,
        extension: "noisemakerpreset",
        format: StateFileFormat::JuceXml,
        folders: tal_noisemaker_folders,
        read: tal,
    },
    Vendor {
        names: &["obxf"],
        only: None,
        extension: "fxp",
        format: StateFileFormat::FxpChunk,
        folders: obxf_folders,
        read: obxf,
    },
    Vendor {
        names: &[
            "ace",
            "bazille",
            "colourcopy",
            "diva",
            "filterscape",
            "hive",
            "mfm",
            "podolski",
            "presswerk",
            "protoverb",
            "repro",
            "satin",
            "triplecheese",
            "twangstrom",
            "tyrell",
            "uhbik",
            "zebra",
            "zrev",
        ],
        only: Some(PluginFormat::Vst3),
        extension: "h2p",
        format: StateFileFormat::Raw,
        folders: uhe_folders,
        read: uhe,
    },
];

impl Vendor {
    pub fn plays(&self, plugin: &PluginInfo) -> bool {
        let name: String = plugin
            .name
            .chars()
            .filter(char::is_ascii_alphanumeric)
            .map(|c| c.to_ascii_lowercase())
            .collect();

        self.only.is_none_or(|format| format == plugin.format)
            && self.names.iter().any(|prefix| name.starts_with(prefix))
    }
}

fn vital(bytes: &[u8]) -> Option<Metadata> {
    let preset: serde_json::Value = serde_json::from_slice(bytes).ok()?;
    let fields = preset.as_object()?;

    if !fields
        .get("settings")
        .is_some_and(serde_json::Value::is_object)
    {
        return None;
    }

    let text = |key: &str| {
        fields
            .get(key)
            .and_then(serde_json::Value::as_str)
            .and_then(bounded)
    };

    Some(Metadata {
        name: text("preset_name"),
        category: text("preset_style"),
        author: text("author"),
        description: text("comments"),
    })
}

fn odin(bytes: &[u8]) -> Option<Metadata> {
    if !bytes.starts_with(b"Odin\0") {
        return None;
    }

    juce::value_tree_xml(bytes).ok()?;

    Some(Metadata::default())
}

fn tal(bytes: &[u8]) -> Option<Metadata> {
    let text = std::str::from_utf8(bytes).ok()?;

    if !text.contains("<tal ") || !text.contains("<program ") {
        return None;
    }

    Some(Metadata::default())
}

fn uhe(bytes: &[u8]) -> Option<Metadata> {
    let text = std::str::from_utf8(bytes).ok()?;

    if !text.contains("#AM=") {
        return None;
    }

    let meta = text
        .strip_prefix("/*@Meta")
        .and_then(|rest| rest.split_once("*/"))
        .map_or("", |(meta, _)| meta);
    let field = |key: &str| {
        let mut lines = meta.lines().map(str::trim);

        lines.find(|line| line.eq_ignore_ascii_case(key))?;

        let value = lines.next()?.trim_matches('\'');

        bounded(value)
    };

    Some(Metadata {
        author: field("Author:"),
        description: field("Description:"),
        ..Metadata::default()
    })
}

fn obxf(bytes: &[u8]) -> Option<Metadata> {
    let program = fxp::program(bytes).ok()?;

    (&program.plugin_id == b"OBXf").then(|| Metadata {
        name: bounded(&program.name),
        ..Metadata::default()
    })
}

fn bounded(text: &str) -> Option<String> {
    let text = text.trim();

    (!text.is_empty()).then(|| text.chars().take(TEXT_LIMIT).collect())
}

fn home() -> Option<PathBuf> {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
}

fn variable(name: &str) -> Option<PathBuf> {
    std::env::var_os(name).map(PathBuf::from)
}

fn vital_folders(_plugin: &str) -> Vec<PathBuf> {
    let Some(home) = home() else {
        return Vec::new();
    };

    if cfg!(target_os = "macos") {
        return vec![home.join("Music/Vital"), home.join("Documents/Vital")];
    }

    if cfg!(target_os = "windows") {
        return vec![home.join("Documents").join("Vital")];
    }

    vec![
        home.join(".local/share/vital"),
        home.join(".local/share/vitalium"),
        home.join("Documents/Vital"),
    ]
}

fn odin_folders(_plugin: &str) -> Vec<PathBuf> {
    if cfg!(target_os = "macos") {
        return vec![PathBuf::from("/Library/Audio/Presets/odin2")];
    }

    if cfg!(target_os = "windows") {
        return variable("PROGRAMDATA")
            .map(|folder| folder.join("odin2"))
            .into_iter()
            .collect();
    }

    home()
        .map(|home| home.join(".local/share/odin2"))
        .into_iter()
        .collect()
}

fn tal_noisemaker_folders(_plugin: &str) -> Vec<PathBuf> {
    let suffix = "TAL-NoiseMaker/presets";

    if cfg!(target_os = "macos") {
        return home()
            .map(|home| {
                home.join("Library/Application Support/ToguAudioLine")
                    .join(suffix)
            })
            .into_iter()
            .collect();
    }

    if cfg!(target_os = "windows") {
        return variable("APPDATA")
            .map(|folder| folder.join("ToguAudioLine").join(suffix))
            .into_iter()
            .collect();
    }

    home()
        .map(|home| home.join(".toguaudioline").join(suffix))
        .into_iter()
        .collect()
}

fn obxf_folders(_plugin: &str) -> Vec<PathBuf> {
    if !cfg!(target_os = "macos") {
        return Vec::new();
    }

    let suffix = "Library/Application Support/Surge Synth Team/OB-Xf/Patches";

    home()
        .map(|home| home.join(suffix))
        .into_iter()
        .chain([PathBuf::from("/").join(suffix)])
        .collect()
}

fn uhe_folders(plugin: &str) -> Vec<PathBuf> {
    let Some(home) = home() else {
        return Vec::new();
    };

    if cfg!(target_os = "macos") {
        let suffix = PathBuf::from("Library/Audio/Presets/u-he").join(plugin);

        return vec![home.join(&suffix), PathBuf::from("/").join(suffix)];
    }

    if cfg!(target_os = "windows") {
        return vec![home
            .join("Documents/u-he")
            .join(format!("{plugin}.data"))
            .join("Presets")];
    }

    vec![home.join(".u-he").join(plugin).join("Presets")]
}

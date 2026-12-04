use serde::{Deserialize, Serialize};

pub const MANIFEST_ENTRY: &str = "manifest.json";
pub const SONGS_PREFIX: &str = "songs/";
pub const SONG_EXTENSION: &str = ".nds";
pub const SOUNDS_PREFIX: &str = "sounds/";
pub const SAMPLES_PREFIX: &str = "samples/";
pub const PINNED_PREFIX: &str = "pinned/";
pub const PLUGINS_PREFIX: &str = "plugins/";
pub const PLUGIN_STATES_PREFIX: &str = "plugin-states/";
pub const FROZEN_PREFIX: &str = "frozen/";
pub const FILES_PREFIX: &str = "files/";

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum EntryKind {
    Manifest,
    Song(String),
    Sound(String),
    Sample(String),
    Pinned(String),
    PluginSound(String),
    PluginState(String),
    Frozen(String),
    File(String),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AssetDescriptor {
    pub name: String,
    pub size: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SongEntry {
    pub id: String,
    pub score: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AssetEntry {
    pub name: String,
    pub bytes: Vec<u8>,
}

impl AssetEntry {
    pub fn new(name: impl Into<String>, bytes: Vec<u8>) -> Self {
        Self {
            name: name.into(),
            bytes,
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ContainerEntries {
    pub manifest: String,
    pub songs: Vec<SongEntry>,
    pub sounds: Vec<AssetEntry>,
    pub samples: Vec<AssetEntry>,
    pub pinned: Vec<AssetEntry>,
    pub plugins: Vec<AssetEntry>,
    pub plugin_states: Vec<AssetEntry>,
    pub frozen: Vec<AssetEntry>,
    pub files: Vec<AssetEntry>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ContainerContents {
    pub manifest: String,
    pub songs: Vec<SongEntry>,
    pub sounds: Vec<AssetDescriptor>,
    pub samples: Vec<AssetDescriptor>,
    pub pinned: Vec<AssetDescriptor>,
    pub plugins: Vec<AssetDescriptor>,
    pub plugin_states: Vec<AssetDescriptor>,
    pub frozen: Vec<AssetDescriptor>,
    pub files: Vec<AssetDescriptor>,
}

mod names;
mod read;
mod write;
pub use read::{is_flac_bytes, is_wav_bytes, read_asset, read_container};
pub use write::write_container;

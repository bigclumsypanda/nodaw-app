use std::collections::HashSet;

use crate::format::error::OpenError;
use crate::format::{MAX_ENTRY_DEPTH, MAX_ENTRY_NAME_BYTES};

use super::read::{read_u16, read_u32};
use super::{
    EntryKind, FILES_PREFIX, FROZEN_PREFIX, MANIFEST_ENTRY, PINNED_PREFIX, PLUGINS_PREFIX,
    PLUGIN_STATES_PREFIX, SAMPLES_PREFIX, SONGS_PREFIX, SONG_EXTENSION, SOUNDS_PREFIX,
};

pub(super) fn validate_entry_name(name: &str) -> Result<EntryKind, OpenError> {
    if name.is_empty() {
        return Err(OpenError::invalid_archive("entry name is empty"));
    }
    if name.as_bytes()[0] == b'/' {
        return Err(OpenError::invalid_archive(format!(
            "entry '{name}' is an absolute path"
        )));
    }
    if name.contains('\\') {
        return Err(OpenError::invalid_archive(format!(
            "entry '{name}' contains a backslash"
        )));
    }
    if name.contains('\0') {
        return Err(OpenError::invalid_archive(format!(
            "entry '{name}' contains a NUL byte"
        )));
    }

    let components: Vec<&str> = name.split('/').collect();
    if components.len() > MAX_ENTRY_DEPTH {
        return Err(OpenError::invalid_archive(format!(
            "entry '{name}' is deeper than {MAX_ENTRY_DEPTH} components"
        )));
    }
    for component in &components {
        if component.is_empty() {
            return Err(OpenError::invalid_archive(format!(
                "entry '{name}' contains an empty path segment"
            )));
        }
        if *component == "." || *component == ".." {
            return Err(OpenError::invalid_archive(format!(
                "entry '{name}' contains a '{component}' path segment"
            )));
        }
        if component.len() > MAX_ENTRY_NAME_BYTES {
            return Err(OpenError::invalid_archive(format!(
                "entry '{name}' has a component longer than {MAX_ENTRY_NAME_BYTES} bytes"
            )));
        }
    }

    match name {
        MANIFEST_ENTRY => Ok(EntryKind::Manifest),
        _ => {
            if let Some(song) = name.strip_prefix(SONGS_PREFIX) {
                return song_name(name, song).map(EntryKind::Song);
            }
            if let Some(asset) = name.strip_prefix(SOUNDS_PREFIX) {
                return validate_asset_name(name, asset, AssetKind::Sound).map(EntryKind::Sound);
            }
            if let Some(asset) = name.strip_prefix(SAMPLES_PREFIX) {
                return validate_asset_name(name, asset, AssetKind::Sample).map(EntryKind::Sample);
            }
            if let Some(asset) = name.strip_prefix(PINNED_PREFIX) {
                return validate_asset_name(name, asset, AssetKind::Pinned).map(EntryKind::Pinned);
            }
            if let Some(asset) = name.strip_prefix(PLUGINS_PREFIX) {
                return plugin_sound_name(name, asset).map(EntryKind::PluginSound);
            }
            if let Some(asset) = name.strip_prefix(PLUGIN_STATES_PREFIX) {
                return hashed_name(name, asset, ".state").map(EntryKind::PluginState);
            }
            if let Some(asset) = name.strip_prefix(FROZEN_PREFIX) {
                return hashed_name(name, asset, ".flac").map(EntryKind::Frozen);
            }
            if let Some(asset) = name.strip_prefix(FILES_PREFIX) {
                return workspace_file_name(name, asset).map(EntryKind::File);
            }

            Err(OpenError::invalid_archive(format!(
                "entry '{name}' is outside the project layout"
            )))
        }
    }
}

fn song_name(full: &str, asset: &str) -> Result<String, OpenError> {
    match asset.strip_suffix(SONG_EXTENSION) {
        Some(id) if crate::format::project::ids::is_song_id(id) => Ok(id.to_string()),
        _ => Err(OpenError::invalid_archive(format!(
            "song entry '{full}' must be songs/<id>.nds"
        ))),
    }
}

fn plugin_sound_name(full: &str, asset: &str) -> Result<String, OpenError> {
    let valid = asset
        .strip_suffix(".json")
        .and_then(|stem| stem.split_once('/'))
        .is_some_and(|(alias, sound)| is_plugin_alias(alias) && is_plugin_sound(sound));

    if !valid {
        return Err(OpenError::invalid_archive(format!(
            "plugin entry '{full}' must be plugins/<alias>/<sound>.json"
        )));
    }

    Ok(asset.to_string())
}

fn is_plugin_alias(alias: &str) -> bool {
    (1..=32).contains(&alias.len())
        && alias.starts_with(|c: char| c.is_ascii_lowercase())
        && alias
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
}

fn is_plugin_sound(sound: &str) -> bool {
    (1..=64).contains(&sound.len())
        && sound.starts_with(|c: char| c.is_ascii_lowercase() || c.is_ascii_digit())
        && sound
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
}

fn workspace_file_name(full: &str, asset: &str) -> Result<String, OpenError> {
    let valid = crate::format::workspace_files::analysis_hash(asset).is_some()
        || asset.split_once('.').is_some_and(|(hash, extension)| {
            crate::format::workspace_files::is_sha256(hash)
                && crate::format::workspace_files::type_for_extension(extension).is_some()
        });

    if !valid {
        return Err(OpenError::invalid_archive(format!(
            "file entry '{full}' must be files/<sha256>.<extension> of an accepted type"
        )));
    }

    Ok(asset.to_string())
}

fn hashed_name(full: &str, asset: &str, extension: &str) -> Result<String, OpenError> {
    let valid = asset.strip_suffix(extension).is_some_and(|hash| {
        hash.len() == 64
            && hash
                .chars()
                .all(|c| c.is_ascii_digit() || ('a'..='f').contains(&c))
    });

    if !valid {
        return Err(OpenError::invalid_archive(format!(
            "entry '{full}' must be named <sha256>{extension}"
        )));
    }

    Ok(asset.to_string())
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum AssetKind {
    Sound,
    Sample,
    Pinned,
}

fn validate_asset_name(full: &str, asset: &str, kind: AssetKind) -> Result<String, OpenError> {
    if asset.is_empty() || asset.contains('/') {
        return Err(OpenError::invalid_archive(format!(
            "entry '{full}' must name a single file"
        )));
    }
    if asset.starts_with('.')
        || asset.ends_with('.')
        || asset.ends_with(' ')
        || asset.contains("..")
    {
        return Err(OpenError::invalid_archive(format!(
            "entry '{full}' has an unsafe file name"
        )));
    }
    let first = asset.chars().next().unwrap_or(' ');
    if !first.is_ascii_alphanumeric() {
        return Err(OpenError::invalid_archive(format!(
            "entry '{full}' must start with a letter or digit"
        )));
    }
    if !asset
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-' | ' '))
    {
        return Err(OpenError::invalid_archive(format!(
            "entry '{full}' contains unsupported characters"
        )));
    }

    let extension = asset
        .rsplit_once('.')
        .map(|(_, ext)| ext.to_ascii_lowercase());
    match kind {
        AssetKind::Sound => {}
        AssetKind::Sample => {
            let capture = asset.starts_with("amp-") && extension.as_deref() == Some("nam");

            if !capture
                && !matches!(
                    extension.as_deref(),
                    Some("wav") | Some("flac") | Some("ogg") | Some("mp3")
                )
            {
                return Err(OpenError::invalid_archive(format!(
                    "sample entry '{full}' must be a .wav, .flac, .ogg or .mp3 file (or an amp-*.nam capture)"
                )));
            }
        }
        AssetKind::Pinned => {
            if extension.as_deref() != Some("wav") {
                return Err(OpenError::invalid_archive(format!(
                    "pinned entry '{full}' must be a .wav render"
                )));
            }
        }
    }

    Ok(asset.to_string())
}

// Validate names before the zip crate parses: it dedups duplicate exact names and `by_index` never shows the second.
pub(super) fn preflight_entry_names(
    bytes: &[u8],
    central_offset: usize,
    central_size: usize,
) -> Result<(), OpenError> {
    const CENTRAL_HEADER_SIGNATURE: u32 = 0x0201_4b50;
    const CENTRAL_HEADER_SIZE: usize = 46;

    let central_end = central_offset + central_size;
    let mut offset = central_offset;
    let mut seen: HashSet<String> = HashSet::new();

    while offset + CENTRAL_HEADER_SIZE <= central_end {
        if read_u32(bytes, offset) != Some(CENTRAL_HEADER_SIGNATURE) {
            return Ok(());
        }
        let Some(name_len) = read_u16(bytes, offset + 28).map(usize::from) else {
            return Ok(());
        };
        let Some(extra_len) = read_u16(bytes, offset + 30).map(usize::from) else {
            return Ok(());
        };
        let Some(comment_len) = read_u16(bytes, offset + 32).map(usize::from) else {
            return Ok(());
        };
        let name_start = offset + CENTRAL_HEADER_SIZE;
        let Some(name_end) = name_start.checked_add(name_len) else {
            return Err(OpenError::invalid_archive(
                "central directory name length overflows",
            ));
        };
        let Some(record_end) = name_end
            .checked_add(extra_len)
            .and_then(|end| end.checked_add(comment_len))
        else {
            return Err(OpenError::invalid_archive(
                "central directory record size overflows",
            ));
        };
        if record_end > central_end {
            return Ok(());
        }

        let name = std::str::from_utf8(&bytes[name_start..name_end]).map_err(|_| {
            OpenError::invalid_archive("central directory entry name is not valid UTF-8")
        })?;
        validate_entry_name(name)?;
        if !seen.insert(name.to_string()) {
            return Err(OpenError::invalid_archive(format!(
                "duplicate entry name '{name}'"
            )));
        }

        offset = record_end;
    }
    Ok(())
}

pub(super) fn is_symlink_mode(mode: Option<u32>) -> bool {
    matches!(mode, Some(mode) if mode & 0o170000 == 0o120000)
}

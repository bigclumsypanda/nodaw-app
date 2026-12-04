use std::collections::HashSet;
use std::io::{Cursor, Read};

use zip::read::ZipArchive;

use crate::format::error::OpenError;
use crate::format::{
    MAX_ANALYSIS_BYTES, MAX_ARCHIVE_BYTES, MAX_BINARY_ENTRY_BYTES, MAX_ENTRY_COUNT, MAX_FROZEN,
    MAX_PINNED, MAX_PLUGIN_SOUNDS, MAX_PLUGIN_SOUND_BYTES, MAX_PLUGIN_STATES,
    MAX_PLUGIN_STATE_BYTES, MAX_PLUGIN_STATE_TOTAL, MAX_SAMPLES, MAX_SONGS, MAX_SOUNDS,
    MAX_TEXT_ENTRY_BYTES, MAX_TOTAL_UNCOMPRESSED, MAX_WORKSPACE_FILES, MAX_WORKSPACE_FILES_TOTAL,
    MAX_WORKSPACE_FILE_BYTES,
};

use super::names::{is_symlink_mode, preflight_entry_names, validate_entry_name};
use super::{
    AssetDescriptor, ContainerContents, EntryKind, SongEntry, MANIFEST_ENTRY, SONGS_PREFIX,
};

pub fn read_container(bytes: &[u8]) -> Result<ContainerContents, OpenError> {
    if bytes.len() > MAX_ARCHIVE_BYTES {
        return Err(OpenError::invalid_archive(format!(
            "container is {} bytes, exceeding the {} byte archive limit",
            bytes.len(),
            MAX_ARCHIVE_BYTES
        )));
    }
    preflight_central_directory(bytes)?;

    let mut archive = ZipArchive::new(Cursor::new(bytes)).map_err(|error| {
        OpenError::invalid_archive(format!("cannot read ZIP container: {error}"))
    })?;

    if archive.len() > MAX_ENTRY_COUNT {
        return Err(OpenError::invalid_archive(format!(
            "container has {} entries, exceeding the {} entry limit",
            archive.len(),
            MAX_ENTRY_COUNT
        )));
    }

    let mut contents = ContainerContents::default();
    let mut manifest = None;
    let mut seen: HashSet<String> = HashSet::new();
    let mut total_uncompressed: usize = 0;
    let mut declared_total_uncompressed: u64 = 0;
    let mut state_total: usize = 0;
    let mut files_total: usize = 0;

    for index in 0..archive.len() {
        let file = archive.by_index(index).map_err(|error| {
            OpenError::invalid_archive(format!("cannot read entry {index}: {error}"))
        })?;

        let name = file.name().to_string();
        let kind = validate_entry_name(&name)?;
        let individual_limit = individual_limit(&kind);

        if file.is_symlink() || is_symlink_mode(file.unix_mode()) {
            return Err(OpenError::invalid_archive(format!(
                "entry '{name}' is a symlink"
            )));
        }
        if let Some(mode) = file.unix_mode() {
            let file_type = mode & 0o170000;
            if file_type != 0 && file_type != 0o100000 && file_type != 0o040000 {
                return Err(OpenError::invalid_archive(format!(
                    "entry '{name}' has an unsupported file type (mode {mode:#o})"
                )));
            }
        }
        if file.encrypted() {
            return Err(OpenError::invalid_archive(format!(
                "entry '{name}' is encrypted"
            )));
        }
        if file.is_dir() {
            return Err(OpenError::invalid_archive(format!(
                "entry '{name}' is an unexpected directory entry"
            )));
        }
        if file.size() > individual_limit as u64 {
            return Err(OpenError::invalid_archive(format!(
                "entry '{name}' declares {} uncompressed bytes, exceeding the {} byte entry limit",
                file.size(),
                individual_limit
            )));
        }

        // Bound the sum of declared uncompressed sizes before touching entry data: a lying archive cannot force a huge decompression.
        declared_total_uncompressed = declared_total_uncompressed
            .checked_add(file.size())
            .ok_or_else(|| {
                OpenError::invalid_archive("declared total uncompressed size overflows")
            })?;
        if declared_total_uncompressed > MAX_TOTAL_UNCOMPRESSED as u64 {
            return Err(OpenError::invalid_archive(format!(
                "container declares {} total uncompressed bytes, exceeding the {} byte total limit",
                declared_total_uncompressed, MAX_TOTAL_UNCOMPRESSED
            )));
        }

        if !seen.insert(name.clone()) {
            return Err(OpenError::invalid_archive(format!(
                "duplicate entry name '{name}'"
            )));
        }

        match &kind {
            EntryKind::Manifest | EntryKind::Song(_) | EntryKind::Sound(_) => {
                let entry = read_bounded(file, &name, individual_limit)?;
                total_uncompressed += entry.len();

                match kind {
                    EntryKind::Manifest => manifest = Some(string_entry(entry, MANIFEST_ENTRY)?),
                    EntryKind::Song(id) => {
                        if contents.songs.len() >= MAX_SONGS {
                            return Err(OpenError::invalid_archive(format!(
                                "container has more than {MAX_SONGS} songs"
                            )));
                        }

                        let score = string_entry(entry, &name)?;

                        contents.songs.push(SongEntry { id, score });
                    }
                    EntryKind::Sound(asset) => {
                        if contents.sounds.len() >= MAX_SOUNDS {
                            return Err(OpenError::invalid_archive(format!(
                                "container has more than {MAX_SOUNDS} sound entries"
                            )));
                        }

                        contents.sounds.push(AssetDescriptor {
                            name: asset,
                            size: entry.len(),
                        });
                    }
                    _ => {}
                }
            }
            EntryKind::Sample(asset) => {
                if contents.samples.len() >= MAX_SAMPLES {
                    return Err(OpenError::invalid_archive(format!(
                        "container has more than {MAX_SAMPLES} sample entries"
                    )));
                }

                let signature = if asset.starts_with("amp-") && asset.ends_with(".nam") {
                    Signature::Capture
                } else {
                    Signature::Sample
                };
                let size = validate_binary(file, &name, individual_limit, signature)?;
                total_uncompressed += size;
                contents.samples.push(AssetDescriptor {
                    name: asset.clone(),
                    size,
                });
            }
            EntryKind::Pinned(asset) => {
                if contents.pinned.len() >= MAX_PINNED {
                    return Err(OpenError::invalid_archive(format!(
                        "container has more than {MAX_PINNED} pinned entries"
                    )));
                }

                let size = validate_binary(file, &name, individual_limit, Signature::Wav)?;
                total_uncompressed += size;
                contents.pinned.push(AssetDescriptor {
                    name: asset.clone(),
                    size,
                });
            }
            EntryKind::PluginSound(asset) => {
                if contents.plugins.len() >= MAX_PLUGIN_SOUNDS {
                    return Err(OpenError::invalid_archive(format!(
                        "container has more than {MAX_PLUGIN_SOUNDS} plugin sounds"
                    )));
                }

                let entry = read_bounded(file, &name, individual_limit)?;
                total_uncompressed += entry.len();
                contents.plugins.push(AssetDescriptor {
                    name: asset.clone(),
                    size: entry.len(),
                });
            }
            EntryKind::PluginState(asset) => {
                if contents.plugin_states.len() >= MAX_PLUGIN_STATES {
                    return Err(OpenError::invalid_archive(format!(
                        "container has more than {MAX_PLUGIN_STATES} plugin states"
                    )));
                }

                let size = validate_state(file, &name, asset, individual_limit)?;
                state_total += size;

                if state_total > MAX_PLUGIN_STATE_TOTAL {
                    return Err(OpenError::invalid_archive(format!(
                        "plugin states exceed the {MAX_PLUGIN_STATE_TOTAL} byte project limit"
                    )));
                }

                total_uncompressed += size;
                contents.plugin_states.push(AssetDescriptor {
                    name: asset.clone(),
                    size,
                });
            }
            EntryKind::File(asset) => {
                if contents.files.len() >= 2 * MAX_WORKSPACE_FILES {
                    return Err(OpenError::invalid_archive(format!(
                        "container has more than {MAX_WORKSPACE_FILES} files"
                    )));
                }

                let analysis = crate::format::workspace_files::analysis_hash(asset);
                let limit = if analysis.is_some() {
                    MAX_ANALYSIS_BYTES
                } else {
                    individual_limit
                };
                let entry = read_bounded(file, &name, limit)?;

                match analysis {
                    Some(hash) => validate_analysis(&name, hash, &entry)?,
                    None => {
                        validate_workspace_file(&name, asset, &entry)?;
                        files_total += entry.len();
                    }
                }

                if files_total > MAX_WORKSPACE_FILES_TOTAL {
                    return Err(OpenError::invalid_archive(format!(
                        "files exceed the {MAX_WORKSPACE_FILES_TOTAL} byte project limit"
                    )));
                }

                total_uncompressed += entry.len();
                contents.files.push(AssetDescriptor {
                    name: asset.clone(),
                    size: entry.len(),
                });
            }
            EntryKind::Frozen(asset) => {
                if contents.frozen.len() >= MAX_FROZEN {
                    return Err(OpenError::invalid_archive(format!(
                        "container has more than {MAX_FROZEN} frozen stems"
                    )));
                }

                let size = validate_binary(file, &name, individual_limit, Signature::Flac)?;
                total_uncompressed += size;
                contents.frozen.push(AssetDescriptor {
                    name: asset.clone(),
                    size,
                });
            }
        }

        if total_uncompressed > MAX_TOTAL_UNCOMPRESSED {
            return Err(OpenError::invalid_archive(format!(
                "container exceeds the {} byte total uncompressed limit",
                MAX_TOTAL_UNCOMPRESSED
            )));
        }
    }

    contents.manifest = manifest.ok_or_else(|| OpenError::missing_resource(MANIFEST_ENTRY))?;

    if contents.songs.is_empty() {
        return Err(OpenError::missing_resource(SONGS_PREFIX));
    }

    Ok(contents)
}

pub fn read_asset(bytes: &[u8], entry_name: &str) -> Result<Vec<u8>, OpenError> {
    let kind = validate_entry_name(entry_name)?;

    if matches!(kind, EntryKind::Manifest | EntryKind::Song(_)) {
        return Err(OpenError::invalid_archive(format!(
            "entry '{entry_name}' is not a project asset"
        )));
    }

    let mut archive = ZipArchive::new(Cursor::new(bytes)).map_err(|error| {
        OpenError::invalid_archive(format!("cannot read ZIP container: {error}"))
    })?;
    let file = archive.by_name(entry_name).map_err(|error| {
        OpenError::invalid_archive(format!("cannot read entry '{entry_name}': {error}"))
    })?;

    read_bounded(file, entry_name, individual_limit(&kind))
}

fn individual_limit(kind: &EntryKind) -> usize {
    match kind {
        EntryKind::Manifest | EntryKind::Song(_) | EntryKind::Sound(_) => MAX_TEXT_ENTRY_BYTES,
        EntryKind::Sample(_) | EntryKind::Pinned(_) | EntryKind::Frozen(_) => {
            MAX_BINARY_ENTRY_BYTES
        }
        EntryKind::PluginSound(_) => MAX_PLUGIN_SOUND_BYTES,
        EntryKind::PluginState(_) => MAX_PLUGIN_STATE_BYTES,
        EntryKind::File(_) => MAX_WORKSPACE_FILE_BYTES,
    }
}

fn validate_workspace_file(name: &str, asset: &str, bytes: &[u8]) -> Result<(), OpenError> {
    use crate::format::workspace_files::{sha256_hex, type_for_extension};

    let (hash, extension) = asset.split_once('.').unwrap_or((asset, ""));

    if sha256_hex(bytes) != hash {
        return Err(OpenError::invalid_archive(format!(
            "file '{name}' does not match its content hash"
        )));
    }

    if !type_for_extension(extension).is_some_and(|file_type| file_type.matches(bytes)) {
        return Err(OpenError::invalid_archive(format!(
            "file '{name}' is not a .{extension} file"
        )));
    }

    Ok(())
}

fn validate_analysis(name: &str, hash: &str, bytes: &[u8]) -> Result<(), OpenError> {
    #[derive(serde::Deserialize)]
    struct Identity {
        version: u32,
        sha256: String,
    }

    let invalid = |error: serde_json::Error| {
        OpenError::invalid_archive(format!("analysis '{name}' is not valid: {error}"))
    };
    let identity: Identity = serde_json::from_slice(bytes).map_err(invalid)?;

    if identity.version != nodaw_models::music::PIPELINE_VERSION && identity.sha256 == hash {
        return Ok(());
    }

    let analysis: nodaw_models::music::SongAnalysis =
        serde_json::from_slice(bytes).map_err(invalid)?;

    analysis
        .validate(hash)
        .map_err(|error| OpenError::invalid_archive(format!("analysis '{name}': {error}")))
}

#[derive(Clone, Copy)]
enum Signature {
    Sample,
    Capture,
    Wav,
    Flac,
}

fn validate_state<R: Read>(
    mut reader: R,
    name: &str,
    asset: &str,
    limit: usize,
) -> Result<usize, OpenError> {
    use sha2::{Digest, Sha256};

    let mut hasher = Sha256::new();
    let mut total = 0usize;
    let mut buffer = [0u8; 64 * 1024];

    loop {
        let read = reader.read(&mut buffer).map_err(|error| {
            OpenError::invalid_archive(format!("cannot read entry '{name}': {error}"))
        })?;

        if read == 0 {
            break;
        }

        total += read;

        if total > limit {
            return Err(OpenError::invalid_archive(format!(
                "entry '{name}' exceeds the {limit} byte uncompressed limit"
            )));
        }

        hasher.update(&buffer[..read]);
    }

    let digest: String = hasher
        .finalize()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();

    if asset.strip_suffix(".state") != Some(digest.as_str()) {
        return Err(OpenError::invalid_archive(format!(
            "plugin state '{name}' does not match its content hash"
        )));
    }

    Ok(total)
}

fn is_json_object_start(bytes: &[u8]) -> bool {
    let bytes = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(bytes);

    bytes
        .iter()
        .find(|byte| !byte.is_ascii_whitespace())
        .is_some_and(|byte| *byte == b'{')
}

pub fn is_wav_bytes(bytes: &[u8]) -> bool {
    bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WAVE"
}

pub fn is_flac_bytes(bytes: &[u8]) -> bool {
    bytes.len() >= 4 && &bytes[0..4] == b"fLaC"
}

pub fn is_compressed_audio_bytes(bytes: &[u8]) -> bool {
    let ogg = bytes.len() >= 4 && &bytes[0..4] == b"OggS";
    let id3 = bytes.len() >= 3 && &bytes[0..3] == b"ID3";
    let frame = bytes.len() >= 2 && bytes[0] == 0xFF && bytes[1] & 0xE0 == 0xE0;

    ogg || id3 || frame
}

fn validate_binary<R: Read>(
    mut reader: R,
    name: &str,
    limit: usize,
    expected: Signature,
) -> Result<usize, OpenError> {
    let mut head = [0u8; 64];
    let mut head_len = 0usize;
    let mut total = 0usize;
    let mut buffer = [0u8; 64 * 1024];

    loop {
        let read = reader.read(&mut buffer).map_err(|error| {
            OpenError::invalid_archive(format!("cannot read entry '{name}': {error}"))
        })?;

        if read == 0 {
            break;
        }

        if head_len < head.len() {
            let copy = (head.len() - head_len).min(read);
            head[head_len..head_len + copy].copy_from_slice(&buffer[..copy]);
            head_len += copy;
        }

        total = total
            .checked_add(read)
            .ok_or_else(|| OpenError::invalid_archive("entry uncompressed size overflows"))?;

        if total > limit {
            return Err(OpenError::invalid_archive(format!(
                "entry '{name}' exceeds the {limit} byte uncompressed limit"
            )));
        }
    }

    let signature = &head[..head_len];
    let (valid, kind) = match expected {
        Signature::Sample => (
            is_wav_bytes(signature)
                || is_flac_bytes(signature)
                || is_compressed_audio_bytes(signature),
            "WAV or FLAC",
        ),
        Signature::Capture => (is_json_object_start(signature), "NAM capture"),
        Signature::Wav => (is_wav_bytes(signature), "WAV render"),
        Signature::Flac => (is_flac_bytes(signature), "FLAC stem"),
    };

    if !valid {
        return Err(OpenError::invalid_archive(format!(
            "entry '{name}' is not a {kind} file"
        )));
    }

    Ok(total)
}

fn read_bounded<R: Read>(mut reader: R, name: &str, limit: usize) -> Result<Vec<u8>, OpenError> {
    let limit = limit as u64;
    let mut bytes = Vec::new();
    reader
        .by_ref()
        .take(limit + 1)
        .read_to_end(&mut bytes)
        .map_err(|error| {
            OpenError::invalid_archive(format!("cannot read entry '{name}': {error}"))
        })?;
    if bytes.len() as u64 > limit {
        return Err(OpenError::invalid_archive(format!(
            "entry '{name}' exceeds the {limit} byte uncompressed limit"
        )));
    }
    Ok(bytes)
}

fn string_entry(bytes: Vec<u8>, name: &str) -> Result<String, OpenError> {
    String::from_utf8(bytes).map_err(|error| {
        OpenError::invalid_archive(format!("entry '{name}' is not valid UTF-8: {error}"))
    })
}

// Bounds the EOCD entry count before ZipArchive::new allocates its entry table; a crafted count would drive a huge allocation.
fn preflight_central_directory(bytes: &[u8]) -> Result<(), OpenError> {
    const EOCD_SIGNATURE: u32 = 0x0605_4b50;
    const ZIP64_EOCD_SIGNATURE: u32 = 0x0606_4b50;
    const ZIP64_LOCATOR_SIGNATURE: u32 = 0x0706_4b50;
    const EOCD_SIZE: usize = 22;
    const MAX_COMMENT: usize = 65_535;

    if bytes.len() < EOCD_SIZE {
        return Err(OpenError::invalid_archive(
            "container is too small to be a ZIP archive",
        ));
    }
    let search_start = bytes.len().saturating_sub(MAX_COMMENT + EOCD_SIZE);
    let search_end = bytes.len().saturating_sub(EOCD_SIZE);
    let mut eocd_offset = None;
    for offset in (search_start..=search_end).rev() {
        if read_u32(bytes, offset) == Some(EOCD_SIGNATURE) {
            eocd_offset = Some(offset);
            break;
        }
    }
    let eocd_offset = eocd_offset
        .ok_or_else(|| OpenError::invalid_archive("missing end-of-central-directory record"))?;

    let entry_count = read_u16(bytes, eocd_offset + 10)
        .ok_or_else(|| OpenError::invalid_archive("truncated end-of-central-directory record"))?
        as usize;
    let central_size = read_u32(bytes, eocd_offset + 12)
        .ok_or_else(|| OpenError::invalid_archive("truncated end-of-central-directory record"))?
        as usize;
    let central_offset = read_u32(bytes, eocd_offset + 16)
        .ok_or_else(|| OpenError::invalid_archive("truncated end-of-central-directory record"))?
        as usize;

    let count =
        if entry_count == 0xFFFF || central_size == 0xFFFF_FFFF || central_offset == 0xFFFF_FFFF {
            if eocd_offset < 20 {
                return Err(OpenError::invalid_archive("zip64 locator out of bounds"));
            }
            let locator_offset = eocd_offset - 20;
            if read_u32(bytes, locator_offset) != Some(ZIP64_LOCATOR_SIGNATURE) {
                return Err(OpenError::invalid_archive("missing zip64 locator record"));
            }
            let zip64_offset = read_u64(bytes, locator_offset + 8)
                .ok_or_else(|| OpenError::invalid_archive("truncated zip64 locator record"))?
                as usize;
            let Some(end) = zip64_offset.checked_add(56) else {
                return Err(OpenError::invalid_archive("zip64 EOCD out of bounds"));
            };
            if end > bytes.len() || read_u32(bytes, zip64_offset) != Some(ZIP64_EOCD_SIGNATURE) {
                return Err(OpenError::invalid_archive(
                    "missing or truncated zip64 EOCD record",
                ));
            }
            read_u64(bytes, zip64_offset + 32)
                .ok_or_else(|| OpenError::invalid_archive("truncated zip64 EOCD record"))?
                as usize
        } else {
            entry_count
        };

    if count > MAX_ENTRY_COUNT {
        return Err(OpenError::invalid_archive(format!(
            "container declares {count} entries, exceeding the {} entry limit",
            MAX_ENTRY_COUNT
        )));
    }
    let Some(central_end) = central_offset.checked_add(central_size) else {
        return Err(OpenError::invalid_archive(
            "central directory size overflows",
        ));
    };
    if central_end > bytes.len() {
        return Err(OpenError::invalid_archive(
            "central directory exceeds the archive size",
        ));
    }

    preflight_entry_names(bytes, central_offset, central_size)?;
    Ok(())
}

pub(super) fn read_u16(bytes: &[u8], offset: usize) -> Option<u16> {
    let slice = bytes.get(offset..offset.checked_add(2)?)?;
    Some(u16::from_le_bytes([slice[0], slice[1]]))
}

pub(super) fn read_u32(bytes: &[u8], offset: usize) -> Option<u32> {
    let slice = bytes.get(offset..offset.checked_add(4)?)?;
    Some(u32::from_le_bytes([slice[0], slice[1], slice[2], slice[3]]))
}

pub(super) fn read_u64(bytes: &[u8], offset: usize) -> Option<u64> {
    let slice = bytes.get(offset..offset.checked_add(8)?)?;
    Some(u64::from_le_bytes([
        slice[0], slice[1], slice[2], slice[3], slice[4], slice[5], slice[6], slice[7],
    ]))
}

#[cfg(test)]
mod tests {
    use super::validate_analysis;

    #[test]
    fn an_analysis_of_an_earlier_pipeline_passes_with_its_file_only() {
        let hash = "a".repeat(64);
        let older = format!(r#"{{"version":1,"sha256":"{hash}","bars":[{{"loudness":-9}}]}}"#);

        assert!(validate_analysis("files/a.analysis.json", &hash, older.as_bytes()).is_ok());
        assert!(
            validate_analysis("files/a.analysis.json", &"b".repeat(64), older.as_bytes()).is_err()
        );
        assert!(validate_analysis("files/a.analysis.json", &hash, b"{}").is_err());
    }
}

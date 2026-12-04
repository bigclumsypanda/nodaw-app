use std::io::{Cursor, Write};

use zip::write::SimpleFileOptions;

use crate::format::error::OpenError;

use super::{
    AssetEntry, ContainerEntries, FILES_PREFIX, FROZEN_PREFIX, MANIFEST_ENTRY, PINNED_PREFIX,
    PLUGINS_PREFIX, PLUGIN_STATES_PREFIX, SAMPLES_PREFIX, SONGS_PREFIX, SONG_EXTENSION,
    SOUNDS_PREFIX,
};

pub fn write_container(entries: &ContainerEntries) -> Result<Vec<u8>, OpenError> {
    let mut writer = zip::ZipWriter::new(Cursor::new(Vec::new()));
    let deflated = SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated)
        .last_modified_time(zip::DateTime::DEFAULT)
        .unix_permissions(0o644);
    let stored = deflated.compression_method(zip::CompressionMethod::Stored);

    write_entry(
        &mut writer,
        MANIFEST_ENTRY,
        stored,
        entries.manifest.as_bytes(),
    )?;
    let mut songs: Vec<_> = entries.songs.iter().collect();
    songs.sort_by(|left, right| left.id.cmp(&right.id));

    for song in songs {
        write_entry(
            &mut writer,
            &format!("{SONGS_PREFIX}{}{SONG_EXTENSION}", song.id),
            deflated,
            song.score.as_bytes(),
        )?;
    }
    write_assets(&mut writer, SOUNDS_PREFIX, &entries.sounds, deflated)?;
    write_assets(&mut writer, SAMPLES_PREFIX, &entries.samples, deflated)?;
    write_assets(&mut writer, PINNED_PREFIX, &entries.pinned, deflated)?;
    write_assets(&mut writer, PLUGINS_PREFIX, &entries.plugins, deflated)?;
    write_assets(
        &mut writer,
        PLUGIN_STATES_PREFIX,
        &entries.plugin_states,
        deflated,
    )?;
    write_assets(&mut writer, FROZEN_PREFIX, &entries.frozen, stored)?;
    write_files(&mut writer, &entries.files, deflated, stored)?;

    let cursor = writer.finish().map_err(|error| {
        OpenError::invalid_archive(format!("cannot finalize container: {error}"))
    })?;
    Ok(cursor.into_inner())
}

fn write_assets(
    writer: &mut zip::ZipWriter<Cursor<Vec<u8>>>,
    prefix: &str,
    assets: &[AssetEntry],
    options: SimpleFileOptions,
) -> Result<(), OpenError> {
    let mut ordered: Vec<&AssetEntry> = assets.iter().collect();
    ordered.sort_by(|left, right| left.name.cmp(&right.name));

    for asset in ordered {
        write_entry(
            writer,
            &format!("{prefix}{}", asset.name),
            options,
            &asset.bytes,
        )?;
    }
    Ok(())
}

fn write_files(
    writer: &mut zip::ZipWriter<Cursor<Vec<u8>>>,
    files: &[AssetEntry],
    deflated: SimpleFileOptions,
    stored: SimpleFileOptions,
) -> Result<(), OpenError> {
    let mut ordered: Vec<&AssetEntry> = files.iter().collect();
    ordered.sort_by(|left, right| left.name.cmp(&right.name));

    for file in ordered {
        let compresses = crate::format::workspace_files::analysis_hash(&file.name).is_some()
            || file
                .name
                .split_once('.')
                .and_then(|(_, extension)| {
                    crate::format::workspace_files::type_for_extension(extension)
                })
                .is_some_and(|file_type| file_type.compresses());

        write_entry(
            writer,
            &format!("{FILES_PREFIX}{}", file.name),
            if compresses { deflated } else { stored },
            &file.bytes,
        )?;
    }
    Ok(())
}

fn write_entry(
    writer: &mut zip::ZipWriter<Cursor<Vec<u8>>>,
    name: &str,
    options: SimpleFileOptions,
    bytes: &[u8],
) -> Result<(), OpenError> {
    writer.start_file(name, options).map_err(|error| {
        OpenError::invalid_archive(format!("cannot start entry '{name}': {error}"))
    })?;
    writer.write_all(bytes).map_err(|error| {
        OpenError::invalid_archive(format!("cannot write entry '{name}': {error}"))
    })
}

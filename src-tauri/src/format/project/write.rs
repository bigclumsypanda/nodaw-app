use crate::format::{
    container::{write_container, ContainerEntries, SongEntry},
    error::OpenError,
};

pub fn write_project_entries(entries: &ContainerEntries) -> Result<Vec<u8>, OpenError> {
    let bytes = write_container(entries)?;
    super::open::open_project(&bytes)?;
    Ok(bytes)
}

pub fn write_project(manifest: &str, songs: &[SongEntry]) -> Result<Vec<u8>, OpenError> {
    write_project_entries(&ContainerEntries {
        manifest: manifest.to_owned(),
        songs: songs.to_vec(),
        ..ContainerEntries::default()
    })
}

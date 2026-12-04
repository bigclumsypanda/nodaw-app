use std::path::Path;

use super::listing::{listed_size, LibraryListing};
use crate::content::manifest::{PackManifest, PACK_MANIFEST_FILE};

pub fn relocate(pack: &Path, folder: &Path) -> Result<(), String> {
    let text = std::fs::read_to_string(pack.join(PACK_MANIFEST_FILE))
        .map_err(|error| format!("cannot read the pack: {error}"))?;
    let mut manifest = PackManifest::parse(&text)?;
    let folder = dunce::canonicalize(folder)
        .map_err(|error| format!("cannot open `{}`: {error}", folder.display()))?;
    let Some(library) = manifest.library.as_mut() else {
        return Err("only a pack made of your own library can be pointed at another folder".into());
    };

    if !Path::new(&library.path).is_absolute() {
        return Err("this library was copied into NoDAW; it does not need its folder".into());
    }

    let listing = LibraryListing::read(pack)?;
    let differing = listing
        .files
        .iter()
        .filter(|file| listed_size(&folder, file) != Some(file.bytes))
        .count();

    if differing > 0 {
        return Err(format!("{differing} of the library's {} files are not in that folder as they were; pick the folder the library was added from", listing.files.len()));
    }

    let moved = folder.to_string_lossy().into_owned();

    library.source = library.source.take().map(|source| {
        source
            .strip_prefix(&library.path)
            .map_or(source.clone(), |rest| format!("{moved}{rest}"))
    });
    library.path = moved;
    std::fs::write(pack.join(PACK_MANIFEST_FILE), manifest.canonical_text()?)
        .map_err(|error| format!("cannot update the pack: {error}"))
}

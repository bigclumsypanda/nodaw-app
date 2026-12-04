use serde::{Deserialize, Serialize};

use super::{PackManifest, MAX_PATH_DEPTH};

pub const USER_ORIGIN: &str = "user";
pub const USER_PACK_PREFIX: &str = "user-";
pub const USER_LICENSE: &str = "user-owned";
pub const LIBRARY_PATH_PREFIX: &str = "library/";
const LIBRARY_FORMATS: [&str; 6] = ["sfz", "sf2", "decent", "multisample", "drumgizmo", "mixed"];
const MAX_LIBRARY_DEPTH: usize = 13;
const MAX_LIBRARY_PATH_BYTES: usize = 600;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PackLibrary {
    pub path: String,
    pub format: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
}

impl PackManifest {
    pub fn is_user(&self) -> bool {
        self.origin.as_deref() == Some(USER_ORIGIN)
    }
}

pub(super) fn validate_user(manifest: &PackManifest) -> Result<(), String> {
    let user = manifest.is_user();

    if manifest
        .origin
        .as_deref()
        .is_some_and(|origin| origin != USER_ORIGIN)
    {
        return Err("pack origin must be `user` when present".into());
    }

    if user != manifest.id.starts_with(USER_PACK_PREFIX)
        || user != manifest.library.is_some()
        || user != (manifest.license.id == USER_LICENSE)
    {
        return Err(format!(
            "a user pack has origin `user`, an id starting with `{USER_PACK_PREFIX}`, the `{USER_LICENSE}` license and a library; other packs have none of them"
        ));
    }

    let Some(library) = &manifest.library else {
        return Ok(());
    };

    if !LIBRARY_FORMATS.contains(&library.format.as_str()) {
        return Err(format!("unknown library format `{}`", library.format));
    }

    let path = std::path::Path::new(&library.path);
    let inside = library.path == "library";

    if !(inside || path.is_absolute()) || library.path.len() > 4096 || library.path.contains('\0') {
        return Err("the library path must be absolute, or `library` inside the pack".into());
    }

    if !manifest.models.is_empty() || !manifest.gear.is_empty() {
        return Err("a user pack holds instruments only".into());
    }

    Ok(())
}

pub(super) fn library_path(manifest: &PackManifest, raw: &str) -> Option<Result<(), String>> {
    let rest = raw.strip_prefix(LIBRARY_PATH_PREFIX)?;

    if !manifest.is_user() {
        return Some(Err(format!(
            "`{raw}`: only a user pack reads from a library"
        )));
    }

    let depth = rest.split('/').count() + 1;
    let valid = !rest.is_empty()
        && raw.len() <= MAX_LIBRARY_PATH_BYTES
        && depth <= MAX_LIBRARY_DEPTH
        && !raw.contains('\\')
        && !raw.contains('\0')
        && rest
            .split('/')
            .all(|part| !part.is_empty() && part != "." && part != "..");

    Some(if valid {
        Ok(())
    } else {
        Err(format!(
            "library path `{raw}` must be relative, without `..`, at most {} levels deep",
            MAX_LIBRARY_DEPTH.max(MAX_PATH_DEPTH)
        ))
    })
}

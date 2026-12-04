use std::collections::{BTreeMap, HashMap};
use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock, PoisonError};
use std::time::SystemTime;

const MAX_MANIFEST_BYTES: u64 = 1024 * 1024;
const MAX_LIBRARY_LISTING_BYTES: u64 = 32 * 1024 * 1024;
pub const LIBRARY_LISTING_FILE: &str = "library.json";
pub const LIBRARY_PREFIX: &str = "library/";

pub(crate) struct PackLibrary {
    pub root: PathBuf,
    pub sizes: Arc<BTreeMap<String, u64>>,
}

impl PackLibrary {
    pub(crate) fn of(pack_root: &Path) -> Result<Option<Self>, String> {
        let manifest = read_json(&pack_root.join("pack.json"), MAX_MANIFEST_BYTES)?;
        let Some(library) = manifest.get("library") else {
            return Ok(None);
        };
        let path = library
            .get("path")
            .and_then(|path| path.as_str())
            .ok_or_else(|| "the pack's library has no path".to_string())?;
        let folder = if Path::new(path).is_absolute() {
            PathBuf::from(path)
        } else {
            pack_root.join(path)
        };
        let root = dunce::canonicalize(&folder).map_err(|_| {
            format!("the library folder `{path}` is missing (moved or on a disconnected drive)")
        })?;

        if !root.is_dir() || root.parent().is_none() {
            return Err(format!("the library folder `{path}` is not a folder"));
        }

        Ok(Some(Self {
            root,
            sizes: Self::listing(&pack_root.join(LIBRARY_LISTING_FILE))?,
        }))
    }

    fn listing(path: &Path) -> Result<Arc<BTreeMap<String, u64>>, String> {
        type Listings =
            Mutex<HashMap<PathBuf, (u64, Option<SystemTime>, Arc<BTreeMap<String, u64>>)>>;
        static LISTINGS: OnceLock<Listings> = OnceLock::new();

        let metadata =
            std::fs::metadata(path).map_err(|_| format!("`{}` is missing", path.display()))?;
        let version = (metadata.len(), metadata.modified().ok());
        let listings = LISTINGS.get_or_init(Default::default);

        if let Some((_, _, sizes)) = listings
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .get(path)
            .filter(|(len, modified, _)| (*len, *modified) == version)
        {
            return Ok(Arc::clone(sizes));
        }

        let sizes = Arc::new(sizes_of(&read_json(path, MAX_LIBRARY_LISTING_BYTES)?)?);
        let mut cached = listings.lock().unwrap_or_else(PoisonError::into_inner);

        if cached.len() >= 64 {
            cached.clear();
        }

        cached.insert(
            path.to_path_buf(),
            (version.0, version.1, Arc::clone(&sizes)),
        );

        Ok(sizes)
    }

    pub(crate) fn file(&self, relative: &str, max_bytes: u64) -> Result<PathBuf, String> {
        let expected = self
            .sizes
            .get(relative)
            .ok_or_else(|| format!("`{relative}` is not in the library listing"))?;
        let joined = self.root.join(relative);
        let metadata = std::fs::symlink_metadata(&joined)
            .map_err(|_| format!("library file `{relative}` is missing"))?;

        if !metadata.file_type().is_file() && !metadata.file_type().is_symlink() {
            return Err(format!("library file `{relative}` is not a regular file"));
        }

        let canonical = dunce::canonicalize(&joined)
            .map_err(|error| format!("cannot resolve `{relative}`: {error}"))?;
        let size = std::fs::metadata(&canonical)
            .map_err(|_| format!("library file `{relative}` is missing"))?
            .len();

        if !canonical.starts_with(&self.root) || !canonical.is_file() {
            return Err(format!("library file `{relative}` escapes its library"));
        }

        if size != *expected {
            return Err(format!(
                "library file `{relative}` has {size} bytes; it had {expected} when it was added (re-add the library)"
            ));
        }

        if size > max_bytes {
            return Err(format!(
                "library file `{relative}` is larger than the {} MiB cap",
                max_bytes / (1024 * 1024)
            ));
        }

        Ok(canonical)
    }
}

fn read_json(path: &Path, cap: u64) -> Result<serde_json::Value, String> {
    let metadata =
        std::fs::metadata(path).map_err(|_| format!("`{}` is missing", path.display()))?;

    if metadata.len() > cap {
        return Err(format!("`{}` is larger than its cap", path.display()));
    }

    let text = std::fs::read_to_string(path)
        .map_err(|error| format!("cannot read `{}`: {error}", path.display()))?;

    serde_json::from_str(&text).map_err(|error| format!("invalid `{}`: {error}", path.display()))
}

fn sizes_of(value: &serde_json::Value) -> Result<BTreeMap<String, u64>, String> {
    let files = value
        .get("files")
        .and_then(|files| files.as_array())
        .ok_or_else(|| "the listing has no files".to_string())?;
    let mut sizes = BTreeMap::new();

    for file in files {
        let path = file.get("path").and_then(|path| path.as_str());
        let bytes = file.get("bytes").and_then(|bytes| bytes.as_u64());

        if let (Some(path), Some(bytes)) = (path, bytes) {
            sizes.insert(path.to_owned(), bytes);
        }
    }

    Ok(sizes)
}

pub(crate) fn pack_root_of(root: &Path, sfz_path: &Path) -> Result<PathBuf, String> {
    let relative = sfz_path
        .strip_prefix(root)
        .map_err(|_| "sfz path escapes the content root".to_string())?;
    let mut components = relative.components();

    let Some(Component::Normal(pack)) = components.next() else {
        return Err("sfz must live inside a content pack folder".into());
    };

    let pack_root = root.join(pack);

    dunce::canonicalize(&pack_root).map_err(|error| format!("cannot open the pack folder: {error}"))
}

pub(crate) fn manifest_sizes(pack_root: &Path) -> Result<BTreeMap<String, u64>, String> {
    let path = pack_root.join("pack.json");

    if !path.is_file() {
        return Err(format!(
            "pack `{}` has no pack.json manifest",
            pack_root.display()
        ));
    }

    sizes_of(&read_json(&path, MAX_MANIFEST_BYTES)?)
}

// A symlinked or swapped file cannot make an instrument read outside its pack.
pub(crate) fn verified_pack_file(
    content_root: &Path,
    relative: &str,
    max_bytes: u64,
) -> Result<PathBuf, String> {
    super::sfz::validate_sample_path(relative)?;

    let root = dunce::canonicalize(content_root)
        .map_err(|error| format!("cannot open content root: {error}"))?;
    let Some((_, in_pack)) = relative.split_once('/') else {
        return Err(format!(
            "`{relative}` must live inside a content pack folder"
        ));
    };
    let joined = root.join(relative);
    let pack_root = pack_root_of(&root, &joined)?;

    if let Some(in_library) = in_pack.strip_prefix(LIBRARY_PREFIX) {
        if let Some(library) = PackLibrary::of(&pack_root)? {
            return library.file(in_library, max_bytes);
        }
    }

    let sizes = manifest_sizes(&pack_root)?;
    let expected = sizes
        .get(in_pack)
        .ok_or_else(|| format!("`{in_pack}` is not in the pack manifest"))?;
    let metadata = std::fs::symlink_metadata(&joined)
        .map_err(|_| format!("pack file `{relative}` is missing"))?;

    if metadata.file_type().is_symlink() || !metadata.file_type().is_file() {
        return Err(format!("pack file `{relative}` is not a regular file"));
    }

    if metadata.len() != *expected {
        return Err(format!(
            "pack file `{relative}` has {} bytes; the pack manifest says {expected}",
            metadata.len()
        ));
    }

    if metadata.len() > max_bytes {
        return Err(format!(
            "pack file `{relative}` is larger than the {} MiB cap",
            max_bytes / (1024 * 1024)
        ));
    }

    let canonical = dunce::canonicalize(&joined)
        .map_err(|error| format!("cannot resolve `{relative}`: {error}"))?;

    if !canonical.starts_with(&pack_root) {
        return Err(format!("pack file `{relative}` escapes its pack"));
    }

    Ok(canonical)
}

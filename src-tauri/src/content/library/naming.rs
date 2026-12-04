use std::collections::BTreeSet;
use std::fs;
use std::path::Path;

use crate::content::manifest::{PackManifest, PACK_MANIFEST_FILE};

pub(super) fn pack_id(content_root: &Path, name: &str, source: &str) -> String {
    let prefix = crate::content::manifest::USER_PACK_ID_PREFIX;
    let source_of = |id: &str| -> Option<Option<String>> {
        let text = fs::read_to_string(content_root.join(id).join(PACK_MANIFEST_FILE)).ok()?;

        Some(
            PackManifest::parse(&text)
                .ok()
                .and_then(|manifest| manifest.library)
                .and_then(|library| library.source),
        )
    };
    let earlier = fs::read_dir(content_root)
        .into_iter()
        .flatten()
        .flatten()
        .map(|entry| entry.file_name().to_string_lossy().into_owned())
        .filter(|id| id.starts_with(prefix))
        .find(|id| source_of(id).flatten().as_deref() == Some(source));

    if let Some(id) = earlier {
        return id;
    }

    let base = format!("{prefix}{}", slug(name, 48));

    (1..)
        .map(|index| {
            if index == 1 {
                base.clone()
            } else {
                format!("{base}-{index}")
            }
        })
        .find(|id| source_of(id).is_none())
        .unwrap_or(base)
}

pub(super) fn unique_slug(name: &str, taken: &mut BTreeSet<String>) -> String {
    let base = slug(name, 40);
    let mut candidate = base.clone();

    for index in 2.. {
        if taken.insert(candidate.clone()) {
            break;
        }

        candidate = format!("{base}-{index}");
    }

    candidate
}

fn slug(name: &str, max: usize) -> String {
    let lowered: String = name
        .to_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect();
    let collapsed = lowered
        .split('-')
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join("-");
    let clipped: String = collapsed.chars().take(max).collect();
    let clipped = clipped.trim_end_matches('-');

    if clipped.is_empty() {
        "library".into()
    } else {
        clipped.to_owned()
    }
}

pub(super) fn clip(text: &str, max: usize) -> String {
    let cleaned: String = text.chars().filter(|c| !c.is_control()).collect();
    let mut out = String::new();

    for c in cleaned.trim().chars() {
        if out.len() + c.len_utf8() > max {
            break;
        }

        out.push(c);
    }

    if out.trim().is_empty() {
        "Library".into()
    } else {
        out
    }
}

pub(super) fn read_text(root: &Path, relative: &str, max: usize) -> Result<String, String> {
    let path = root.join(relative);
    let metadata = fs::metadata(&path).map_err(|_| format!("`{relative}` is missing"))?;

    if metadata.len() as usize > max {
        return Err(format!("`{relative}` is too large"));
    }

    fs::read(&path)
        .map(|bytes| super::text_encoding::decode(&bytes).0)
        .map_err(|error| format!("cannot read `{relative}`: {error}"))
}

pub(super) fn nonce() -> String {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or_default();

    format!("{}-{nanos}", std::process::id())
}

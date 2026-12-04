use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};

use super::PackManifest;

const MAX_GEAR: usize = 1024;
pub(super) const GEAR_EXTENSION: &str = "nam";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PackGear {
    pub kind: String,
    pub path: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tags: Vec<String>,
}

pub(super) fn validate_gear(manifest: &PackManifest) -> Result<(), String> {
    let files: BTreeSet<&str> = manifest
        .files
        .iter()
        .map(|file| file.path.as_str())
        .collect();
    let mut referenced = BTreeSet::new();

    if manifest.gear.len() > MAX_GEAR {
        return Err(format!("pack has more than {MAX_GEAR} captures and IRs"));
    }

    for gear in &manifest.gear {
        let extension = match gear.kind.as_str() {
            "amp" => GEAR_EXTENSION,
            "cab" => "wav",
            other => return Err(format!("gear `{}` has unknown kind `{other}`", gear.path)),
        };

        if !gear
            .path
            .to_ascii_lowercase()
            .ends_with(&format!(".{extension}"))
        {
            return Err(format!(
                "{} `{}` must be a .{extension} file",
                gear.kind, gear.path
            ));
        }

        if !files.contains(gear.path.as_str()) {
            return Err(format!("gear `{}` is not a listed file", gear.path));
        }

        if gear.name.trim().is_empty()
            || gear.name.len() > 128
            || gear.tags.len() > 32
            || gear.tags.iter().any(|tag| tag.is_empty() || tag.len() > 32)
        {
            return Err(format!(
                "gear `{}` needs a name (≤ 128) and at most 32 short tags",
                gear.path
            ));
        }

        if !referenced.insert(gear.path.as_str()) {
            return Err(format!("gear `{}` is listed twice", gear.path));
        }
    }

    for file in &manifest.files {
        let lower = file.path.to_ascii_lowercase();
        let document = lower.ends_with(".txt") || lower.ends_with(".md");

        if lower.ends_with(&format!(".{GEAR_EXTENSION}")) && manifest.gear.is_empty() {
            return Err(format!("`{}` belongs in a gear pack", file.path));
        }

        if !manifest.gear.is_empty() && !document && !referenced.contains(file.path.as_str()) {
            return Err(format!(
                "gear pack file `{}` is not a listed capture or IR",
                file.path
            ));
        }
    }

    Ok(())
}

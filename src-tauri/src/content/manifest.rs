use std::path::{Component, Path};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

mod articulations;
mod gear;
mod models;
mod playing;
mod sources;
mod user;

use articulations::validate_articulations;
pub use articulations::ArticulationEntry;
pub use gear::PackGear;
pub use models::PackModel;
pub(crate) use models::{license_allowed, license_needs_acceptance, runnable_models};
use sources::{validate_file_origin, validate_instrument_source};
pub use user::{
    PackLibrary, LIBRARY_PATH_PREFIX, USER_LICENSE, USER_ORIGIN,
    USER_PACK_PREFIX as USER_PACK_ID_PREFIX,
};

pub const PACK_FORMAT_ID: &str = "nodaw/pack";
pub const PACK_FORMAT_VERSION: u32 = 1;
pub const PACK_MANIFEST_FILE: &str = "pack.json";
pub const MAX_MANIFEST_BYTES: u64 = 1024 * 1024;
pub const MAX_PACK_FILES: usize = 4096;
pub const MAX_FILE_BYTES: u64 = 512 * 1024 * 1024;
pub const MAX_TOTAL_BYTES: u64 = 8 * 1024 * 1024 * 1024;
pub const MAX_PACK_INSTRUMENTS: usize = 256;
pub const MAX_PATH_BYTES: usize = 256;
pub const MAX_PATH_DEPTH: usize = 4;

const ALLOWED_EXTENSIONS: [&str; 9] = [
    "sfz", "sf2", "txt", "wav", "flac", "ogg", "aif", "aiff", "mp3",
];
const ALLOWED_TIERS: [&str; 1] = ["gm"];
const MAX_DRUM_LANES: usize = 48;
const MAX_SOUNDFONT_BANK: u16 = 128;
const AUDIO_EXTENSIONS: [&str; 6] = ["wav", "flac", "ogg", "aif", "aiff", "mp3"];

pub fn is_audio_reference(raw: &str) -> bool {
    std::path::Path::new(raw)
        .extension()
        .and_then(|value| value.to_str())
        .map(|value| value.to_ascii_lowercase())
        .is_some_and(|extension| AUDIO_EXTENSIONS.contains(&extension.as_str()))
}
pub(crate) const ALLOWED_LICENSES: [&str; 10] = [
    "CC0-1.0",
    "CC-BY-3.0",
    "CC-BY-4.0",
    "CC-BY-SA-3.0",
    "CC-BY-SA-4.0",
    "MIT",
    "BSD-2-Clause",
    "BSD-3-Clause",
    "Apache-2.0",
    "Unlicense",
];
const ALLOWED_ROLES: [&str; 7] = ["bass", "pad", "keys", "lead", "arp", "drums", "fx"];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PackFormat {
    pub id: String,
    pub version: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PackLicense {
    pub id: String,
    pub author: String,
    pub source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PackFile {
    pub path: String,
    pub sha256: String,
    pub bytes: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub license: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PackInstrument {
    pub id: String,
    pub name: String,
    pub path: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bank: Option<u16>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub program: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tier: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub drum_map: Option<std::collections::BTreeMap<String, DrumMapEntry>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub articulations: Option<std::collections::BTreeMap<String, ArticulationEntry>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default_articulation: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dynamics_cc: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub vibrato_cc: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default_chain: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub chain_gain_db: Option<f32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub playable_range: Option<[u8; 2]>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tuning: Option<Vec<u8>>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub portable: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fill_kit: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sample: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub category: Option<String>,
    pub roles: Vec<String>,
    pub tags: Vec<String>,
    pub description: String,
    #[serde(default)]
    pub gain_db: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DrumMapEntry {
    pub notes: Vec<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cc: Option<std::collections::BTreeMap<String, u8>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PackManifest {
    pub format: PackFormat,
    pub id: String,
    pub name: String,
    pub version: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub revision: Option<String>,
    pub license: PackLicense,
    pub files: Vec<PackFile>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub instruments: Vec<PackInstrument>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub models: Vec<PackModel>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub gear: Vec<PackGear>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub origin: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub library: Option<PackLibrary>,
}

impl PackManifest {
    pub fn parse(text: &str) -> Result<Self, String> {
        let manifest: PackManifest =
            serde_json::from_str(text).map_err(|error| format!("invalid pack.json: {error}"))?;

        manifest.validate()?;

        Ok(manifest)
    }

    pub fn validate(&self) -> Result<(), String> {
        user::validate_user(self)?;
        self.validate_identity()?;
        self.validate_files()?;
        gear::validate_gear(self)?;
        models::validate_models(self)?;
        self.validate_instruments()?;

        Ok(())
    }

    fn validate_identity(&self) -> Result<(), String> {
        if self.format.id != PACK_FORMAT_ID {
            return Err(format!(
                "pack format must be `{PACK_FORMAT_ID}`, got `{}`",
                self.format.id
            ));
        }

        if self.format.version != PACK_FORMAT_VERSION {
            return Err(format!(
                "pack format version {} is not supported (expected {PACK_FORMAT_VERSION})",
                self.format.version
            ));
        }

        validate_id(&self.id, "pack id")?;
        validate_version(&self.version)?;

        if let Some(revision) = &self.revision {
            let hex = revision
                .chars()
                .all(|c| c.is_ascii_digit() || ('a'..='f').contains(&c));

            if revision.len() != 64 || !hex {
                return Err("pack revision must be a lowercase sha256".into());
            }
        }

        if !license_allowed(&self.license.id, &self.id) && !self.is_user() {
            return Err(format!(
                "license `{}` is not on the content policy allowlist",
                self.license.id
            ));
        }

        validate_text(&self.name, "pack name", 96)?;
        validate_text(&self.license.author, "license author", 200)?;

        let user_source = self.is_user() && self.license.source.is_empty();

        if !user_source
            && !self.license.source.starts_with("https://")
            && !self.license.source.starts_with("http://")
        {
            return Err("license source must be an http(s) URL".into());
        }

        if self.license.source.len() > 512 {
            return Err("license source is too long".into());
        }

        if self.license.source.chars().any(char::is_control) {
            return Err("license source must not contain control characters".into());
        }

        Ok(())
    }

    fn validate_files(&self) -> Result<(), String> {
        if self.files.is_empty() {
            return Err("pack has no files".into());
        }

        if self.files.len() > MAX_PACK_FILES {
            return Err(format!("pack has more than {MAX_PACK_FILES} files"));
        }

        let mut total = 0u64;
        let mut paths = std::collections::BTreeSet::new();

        for file in &self.files {
            validate_relative_path(&file.path)?;

            if !paths.insert(file.path.clone()) {
                return Err(format!("duplicate file path `{}`", file.path));
            }

            if file.bytes > MAX_FILE_BYTES {
                return Err(format!(
                    "file `{}` is larger than the 512 MiB cap",
                    file.path
                ));
            }

            total = total.saturating_add(file.bytes);

            if total > MAX_TOTAL_BYTES {
                return Err("pack payload is larger than the 8 GiB cap".into());
            }

            validate_sha256(&file.sha256, &file.path)?;
            validate_file_origin(file, &self.id)?;
        }

        Ok(())
    }

    fn validate_instruments(&self) -> Result<(), String> {
        if self.instruments.len() > MAX_PACK_INSTRUMENTS {
            return Err(format!(
                "pack has more than {MAX_PACK_INSTRUMENTS} instruments"
            ));
        }

        let file_paths: std::collections::BTreeSet<&str> =
            self.files.iter().map(|file| file.path.as_str()).collect();
        let mut ids = std::collections::BTreeSet::new();

        for instrument in &self.instruments {
            validate_instrument_id(&instrument.id)?;

            if !instrument.id.starts_with(&format!("{}/", self.id)) {
                return Err(format!(
                    "instrument `{}` must be namespaced under pack `{}`",
                    instrument.id, self.id
                ));
            }

            if !ids.insert(instrument.id.as_str()) {
                return Err(format!("duplicate instrument id `{}`", instrument.id));
            }

            let in_library = user::library_path(self, &instrument.path)
                .transpose()?
                .is_some();

            if !in_library {
                validate_relative_path(&instrument.path)?;
            }

            validate_instrument_source(instrument, &file_paths)?;
            validate_articulations(instrument, &file_paths)?;

            if !in_library && !file_paths.contains(instrument.path.as_str()) {
                return Err(format!(
                    "instrument `{}` references `{}`, which is not in the file list",
                    instrument.id, instrument.path
                ));
            }

            if instrument.roles.is_empty() || instrument.roles.len() > ALLOWED_ROLES.len() {
                return Err(format!(
                    "instrument `{}` needs at least one role",
                    instrument.id
                ));
            }

            for role in &instrument.roles {
                if !ALLOWED_ROLES.contains(&role.as_str()) {
                    return Err(format!(
                        "instrument `{}` has unknown role `{role}`",
                        instrument.id
                    ));
                }
            }

            if instrument.tags.len() > 16 {
                return Err(format!("instrument `{}` has too many tags", instrument.id));
            }

            for tag in &instrument.tags {
                validate_text(tag, "instrument tag", 24)?;
            }

            validate_text(&instrument.name, "instrument name", 96)?;
            validate_text(&instrument.description, "instrument description", 240)?;

            if !instrument.gain_db.is_finite() || !(-24.0..=36.0).contains(&instrument.gain_db) {
                return Err(format!(
                    "instrument `{}` gainDb must be within -24..36",
                    instrument.id
                ));
            }
        }

        Ok(())
    }

    // Dependency locks pin this hash; the user library folder is left out so a relocated library keeps its locks.
    pub fn pack_hash(&self) -> Result<String, String> {
        let mut value = serde_json::to_value(self)
            .map_err(|error| format!("cannot serialize manifest: {error}"))?;

        for pointer in ["/library/path", "/library/source"] {
            if let Some(path) = value.pointer_mut(pointer) {
                *path = serde_json::Value::String(String::new());
            }
        }

        let canonical = canonical_json(&value);
        let mut hasher = Sha256::new();

        hasher.update(canonical.as_bytes());

        Ok(format!("{:x}", hasher.finalize()))
    }

    pub fn canonical_text(&self) -> Result<Vec<u8>, String> {
        let value = serde_json::to_value(self)
            .map_err(|error| format!("cannot serialize manifest: {error}"))?;

        Ok(canonical_json(&value).into_bytes())
    }
}

pub fn validate_id(id: &str, what: &str) -> Result<(), String> {
    let bytes = id.as_bytes();

    if bytes.is_empty() || bytes.len() > 64 {
        return Err(format!("{what} must be 1..64 characters"));
    }

    if !bytes[0].is_ascii_lowercase() && !bytes[0].is_ascii_digit() {
        return Err(format!(
            "{what} must start with a lowercase letter or digit"
        ));
    }

    for byte in bytes {
        if !byte.is_ascii_lowercase() && !byte.is_ascii_digit() && *byte != b'-' {
            return Err(format!(
                "{what} may only contain lowercase letters, digits and `-`"
            ));
        }
    }

    Ok(())
}

fn validate_version(version: &str) -> Result<(), String> {
    let bytes = version.as_bytes();

    if bytes.is_empty() || bytes.len() > 64 {
        return Err("pack version must be 1..64 characters".into());
    }

    if !bytes[0].is_ascii_alphanumeric() {
        return Err("pack version must start with a letter or digit".into());
    }

    for byte in bytes {
        if !byte.is_ascii_alphanumeric() && *byte != b'.' && *byte != b'+' && *byte != b'-' {
            return Err("pack version contains an unsupported character".into());
        }
    }

    Ok(())
}

fn validate_instrument_id(id: &str) -> Result<(), String> {
    if id.is_empty() || id.len() > 96 {
        return Err("instrument id must be 1..96 characters".into());
    }

    if id.starts_with('/') || id.ends_with('/') || id.contains("//") {
        return Err(format!("instrument id `{id}` has an invalid segment"));
    }

    for byte in id.as_bytes() {
        if !byte.is_ascii_lowercase() && !byte.is_ascii_digit() && *byte != b'-' && *byte != b'/' {
            return Err(format!(
                "instrument id `{id}` may only contain lowercase letters, digits, `-` and `/`"
            ));
        }
    }

    Ok(())
}

fn validate_sha256(hash: &str, path: &str) -> Result<(), String> {
    if hash.len() != 64
        || !hash
            .bytes()
            .all(|byte| byte.is_ascii_hexdigit() && !byte.is_ascii_uppercase())
    {
        return Err(format!("file `{path}` has an invalid sha256"));
    }

    Ok(())
}

fn validate_text(value: &str, what: &str, max: usize) -> Result<(), String> {
    if value.trim().is_empty() || value.len() > max {
        return Err(format!("{what} must be 1..{max} characters"));
    }

    if value.chars().any(char::is_control) {
        return Err(format!("{what} must not contain control characters"));
    }

    Ok(())
}

pub fn validate_relative_path(raw: &str) -> Result<std::path::PathBuf, String> {
    if raw.is_empty() || raw.len() > MAX_PATH_BYTES {
        return Err("pack file path must be 1..256 characters".into());
    }

    if raw.contains('\0') || raw.contains('\\') {
        return Err(format!("path `{raw}` contains an unsupported character"));
    }

    let path = Path::new(raw);

    if path.is_absolute() {
        return Err(format!("path `{raw}` must be relative"));
    }

    let mut depth = 0usize;

    for component in path.components() {
        match component {
            Component::Normal(name) => {
                let name = name.to_string_lossy();

                if name.len() > 128 {
                    return Err(format!(
                        "path `{raw}` has a segment longer than 128 characters"
                    ));
                }

                depth += 1;
            }
            _ => return Err(format!("path `{raw}` must not contain `..`, `.` or a root")),
        }
    }

    if depth == 0 || depth > MAX_PATH_DEPTH {
        return Err(format!(
            "path `{raw}` must be 1..{MAX_PATH_DEPTH} levels deep"
        ));
    }

    let extension = path
        .extension()
        .and_then(|value| value.to_str())
        .map(|value| value.to_ascii_lowercase())
        .unwrap_or_default();

    if !ALLOWED_EXTENSIONS.contains(&extension.as_str())
        && !models::MODEL_EXTENSIONS.contains(&extension.as_str())
        && extension != gear::GEAR_EXTENSION
    {
        return Err(format!(
            "path `{raw}` has unsupported extension `.{}`",
            if extension.is_empty() {
                "?"
            } else {
                &extension
            }
        ));
    }

    Ok(path.to_path_buf())
}

fn canonical_json(value: &serde_json::Value) -> String {
    match value {
        serde_json::Value::Object(map) => {
            let mut keys: Vec<&String> = map.keys().collect();

            keys.sort();

            let mut out = String::from("{");
            let mut first = true;

            for key in keys {
                if !first {
                    out.push(',');
                }

                first = false;
                out.push_str(&serde_json::to_string(key).expect("key"));
                out.push(':');
                out.push_str(&canonical_json(&map[key]));
            }

            out.push('}');
            out
        }
        serde_json::Value::Array(items) => {
            let parts: Vec<String> = items.iter().map(canonical_json).collect();

            format!("[{}]", parts.join(","))
        }
        other => serde_json::to_string(other).expect("json scalar"),
    }
}

#[cfg(test)]
mod tests;

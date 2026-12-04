use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::content::manifest::{
    license_allowed, license_needs_acceptance, validate_id, PackLicense, PackManifest,
};

pub const INDEX_FORMAT_ID: &str = "nodaw/content-index";
pub const INDEX_FORMAT_VERSION: u32 = 1;
pub const MAX_INDEX_BYTES: u64 = 4 * 1024 * 1024;
const MAX_INDEX_PACKS: usize = 512;
const MAX_PARTS: usize = 64;
pub const MAX_PART_BYTES: u64 = 2 * 1024 * 1024 * 1024;
const MAX_SOURCES: usize = 4;
pub const MAX_DEMO_BYTES: u64 = 8 * 1024 * 1024;
const TIERS: [&str; 4] = ["core", "recommended", "optional", "share-alike"];
const SHARE_ALIKE_PREFIX: &str = "CC-BY-SA";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct IndexFormat {
    pub id: String,
    pub version: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct IndexFile {
    pub url: String,
    pub bytes: u64,
    pub sha256: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct IndexInstrument {
    pub id: String,
    pub name: String,
    pub roles: Vec<String>,
    pub tags: Vec<String>,
    pub description: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct IndexModel {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub description: String,
    pub runtime: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct IndexDocument {
    pub title: String,
    pub url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct IndexAcceptance {
    pub summary: String,
    pub documents: Vec<IndexDocument>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct IndexPack {
    pub id: String,
    pub name: String,
    pub version: String,
    pub revision: String,
    pub tier: String,
    pub summary: String,
    pub license: PackLicense,
    pub installed_bytes: u64,
    #[serde(default)]
    pub instruments: Vec<IndexInstrument>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub models: Vec<IndexModel>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub acceptance: Option<IndexAcceptance>,
    #[serde(default)]
    pub parts: Vec<IndexFile>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub manifest: Option<PackManifest>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub sources: BTreeMap<String, Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub demo: Option<IndexFile>,
}

impl IndexPack {
    pub fn download_bytes(&self) -> u64 {
        match &self.manifest {
            Some(manifest) => manifest.files.iter().map(|file| file.bytes).sum(),
            None => self.parts.iter().map(|part| part.bytes).sum(),
        }
    }

    fn keep_runnable(&mut self, available: &dyn Fn(&str) -> bool) -> bool {
        self.models.retain(|model| available(&model.runtime));

        let Some(manifest) = &mut self.manifest else {
            return !self.models.is_empty();
        };

        manifest.models.retain(|model| available(&model.runtime));

        let kept: std::collections::BTreeSet<String> = manifest
            .models
            .iter()
            .map(|model| model.id.clone())
            .collect();

        manifest
            .files
            .retain(|file| file.model.as_ref().is_none_or(|model| kept.contains(model)));
        self.sources
            .retain(|path, _| manifest.files.iter().any(|file| &file.path == path));
        self.installed_bytes = manifest.files.iter().map(|file| file.bytes).sum();

        !manifest.models.is_empty()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ContentIndex {
    pub format: IndexFormat,
    pub packs: Vec<IndexPack>,
}

impl ContentIndex {
    pub fn parse(text: &str) -> Result<Self, String> {
        let index: ContentIndex = serde_json::from_str(text)
            .map_err(|error| format!("invalid content index: {error}"))?;

        index.validate()?;

        Ok(index)
    }

    pub fn pack(&self, id: &str) -> Option<&IndexPack> {
        self.packs.iter().find(|pack| pack.id == id)
    }

    pub fn for_runtimes(mut self, available: &dyn Fn(&str) -> bool) -> Self {
        self.packs.retain_mut(|pack| {
            (pack.models.is_empty() && pack.manifest.is_none()) || pack.keep_runnable(available)
        });

        self
    }

    fn validate(&self) -> Result<(), String> {
        if self.format.id != INDEX_FORMAT_ID || self.format.version != INDEX_FORMAT_VERSION {
            return Err(format!(
                "content index format must be `{INDEX_FORMAT_ID}` version {INDEX_FORMAT_VERSION}"
            ));
        }

        if self.packs.len() > MAX_INDEX_PACKS {
            return Err(format!(
                "content index lists more than {MAX_INDEX_PACKS} packs"
            ));
        }

        let mut ids = std::collections::BTreeSet::new();

        for pack in &self.packs {
            validate_pack(pack)?;

            if !ids.insert(pack.id.as_str()) {
                return Err(format!("content index lists pack `{}` twice", pack.id));
            }
        }

        Ok(())
    }
}

fn validate_pack(pack: &IndexPack) -> Result<(), String> {
    validate_id(&pack.id, "pack id")?;
    validate_sha256(&pack.revision, "revision")?;

    if !TIERS.contains(&pack.tier.as_str()) {
        return Err(format!(
            "pack `{}` has unknown tier `{}`",
            pack.id, pack.tier
        ));
    }

    if !license_allowed(&pack.license.id, &pack.id) {
        return Err(format!(
            "pack `{}` license `{}` is not on the content policy allowlist",
            pack.id, pack.license.id
        ));
    }

    let share_alike = pack.license.id.starts_with(SHARE_ALIKE_PREFIX);

    if share_alike != (pack.tier == "share-alike") {
        return Err(format!(
            "pack `{}` is licensed `{}` but offered as `{}`; CC-BY-SA packs and only they use the share-alike tier",
            pack.id, pack.license.id, pack.tier
        ));
    }

    for (text, what, max) in [
        (&pack.name, "name", 96),
        (&pack.version, "version", 32),
        (&pack.summary, "summary", 240),
    ] {
        validate_text(text, what, max)?;
    }

    match &pack.manifest {
        Some(manifest) => validate_loose(pack, manifest)?,
        None => {
            if pack.parts.is_empty() || pack.parts.len() > MAX_PARTS || !pack.sources.is_empty() {
                return Err(format!("pack `{}` must list 1..{MAX_PARTS} parts", pack.id));
            }

            for part in &pack.parts {
                validate_file(part, MAX_PART_BYTES)?;
            }
        }
    }

    if let Some(demo) = &pack.demo {
        validate_file(demo, MAX_DEMO_BYTES)?;
    }

    validate_acceptance(pack)?;

    for model in &pack.models {
        if !model.id.starts_with(&format!("{}/", pack.id)) {
            return Err(format!(
                "model `{}` must be namespaced under pack `{}`",
                model.id, pack.id
            ));
        }

        validate_text(&model.name, "model name", 96)?;
        validate_text(&model.kind, "model kind", 32)?;
        validate_text(&model.description, "model description", 240)?;

        if nodaw_models::runtime::of_kind(&model.kind) != Some(model.runtime.as_str()) {
            return Err(format!(
                "model `{}` must name the runtime of its kind",
                model.id
            ));
        }

        let declared = pack.manifest.as_ref().is_none_or(|manifest| {
            manifest
                .models
                .iter()
                .any(|entry| entry.id == model.id && entry.runtime == model.runtime)
        });

        if !declared {
            return Err(format!(
                "model `{}` is not in the pack's manifest",
                model.id
            ));
        }
    }

    for instrument in &pack.instruments {
        if !instrument.id.starts_with(&format!("{}/", pack.id)) {
            return Err(format!(
                "instrument `{}` must be namespaced under pack `{}`",
                instrument.id, pack.id
            ));
        }

        validate_text(&instrument.name, "instrument name", 96)?;
        validate_text(&instrument.description, "instrument description", 240)?;
    }

    Ok(())
}

fn validate_loose(pack: &IndexPack, manifest: &PackManifest) -> Result<(), String> {
    manifest.validate()?;

    let same = manifest.id == pack.id
        && manifest.version == pack.version
        && manifest.revision.as_deref() == Some(pack.revision.as_str())
        && !manifest.models.is_empty();

    if !same || !pack.parts.is_empty() {
        return Err(format!(
            "pack `{}` must be a model pack whose manifest has its id, version and revision, without parts",
            pack.id
        ));
    }

    if pack.installed_bytes != pack.download_bytes() {
        return Err(format!(
            "pack `{}` states the wrong installed size",
            pack.id
        ));
    }

    let paths: std::collections::BTreeSet<&str> = manifest
        .files
        .iter()
        .map(|file| file.path.as_str())
        .collect();

    if paths != pack.sources.keys().map(String::as_str).collect() {
        return Err(format!(
            "pack `{}` must give sources for exactly its files",
            pack.id
        ));
    }

    for (path, urls) in &pack.sources {
        if urls.is_empty() || urls.len() > MAX_SOURCES {
            return Err(format!("`{path}` needs 1..{MAX_SOURCES} sources"));
        }

        for url in urls {
            validate_url(url)?;
        }
    }

    Ok(())
}

fn validate_acceptance(pack: &IndexPack) -> Result<(), String> {
    let needed = license_needs_acceptance(&pack.license.id);

    let Some(acceptance) = &pack.acceptance else {
        if needed {
            return Err(format!("pack `{}` needs license terms to accept", pack.id));
        }

        return Ok(());
    };

    if !needed {
        return Err(format!(
            "pack `{}` is licensed `{}`, which needs no acceptance",
            pack.id, pack.license.id
        ));
    }

    validate_text(&acceptance.summary, "license summary", 2000)?;

    if acceptance.documents.is_empty() || acceptance.documents.len() > 8 {
        return Err(format!(
            "pack `{}` must link 1..8 license documents",
            pack.id
        ));
    }

    for document in &acceptance.documents {
        validate_text(&document.title, "license document title", 96)?;

        if !document.url.starts_with("https://")
            || document.url.len() > 512
            || document.url.chars().any(char::is_control)
        {
            return Err(format!(
                "license document `{}` needs an https URL",
                document.title
            ));
        }
    }

    Ok(())
}

fn validate_file(file: &IndexFile, max_bytes: u64) -> Result<(), String> {
    validate_url(&file.url)?;

    if file.bytes == 0 || file.bytes > max_bytes {
        return Err(format!("download `{}` has an invalid size", file.url));
    }

    validate_sha256(&file.sha256, "sha256")
}

pub fn validate_url(url: &str) -> Result<(), String> {
    let secure = url.starts_with("https://")
        || (cfg!(any(test, debug_assertions)) && url.starts_with("http://127.0.0.1:"));

    if !secure || url.len() > 1024 || url.chars().any(char::is_control) {
        return Err(format!("download URL `{url}` must be a plain https URL"));
    }

    Ok(())
}

fn validate_sha256(value: &str, what: &str) -> Result<(), String> {
    let hex = value
        .chars()
        .all(|c| c.is_ascii_digit() || ('a'..='f').contains(&c));

    if value.len() != 64 || !hex {
        return Err(format!("{what} must be a lowercase sha256"));
    }

    Ok(())
}

fn validate_text(value: &str, what: &str, max: usize) -> Result<(), String> {
    if value.trim().is_empty() || value.len() > max || value.chars().any(char::is_control) {
        return Err(format!("{what} must be 1..{max} printable characters"));
    }

    Ok(())
}

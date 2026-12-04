use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Serialize};

use super::{validate_text, PackManifest, ALLOWED_LICENSES};

pub(super) const MODEL_EXTENSIONS: [&str; 5] = ["onnx", "gguf", "bin", "json", "md"];
const LICENSE_EXCEPTIONS: [(&str, &str); 4] = [
    ("LicenseRef-StabilityAI-Community", "stable-audio-sfx"),
    ("LicenseRef-Gemma", "stable-audio-sfx"),
    ("LicenseRef-Philharmonia", "philharmonia-plucked"),
    ("LicenseRef-UnrealInstruments", "unreal-guitar"),
];
const MAX_MODELS: usize = 4;

struct ModelKind {
    id: &'static str,
    roles: &'static [&'static str],
    options: &'static [&'static str],
}

const KINDS: [ModelKind; 5] = [
    ModelKind {
        id: "perception",
        roles: &[
            "aesthetics",
            "aestheticsConfig",
            "clapAudio",
            "clapText",
            "clapTokenizer",
        ],
        options: &[],
    },
    ModelKind {
        id: "sfx-generator",
        roles: &["dit", "autoencoder", "conditioner", "textEncoder", "vocab"],
        options: &[
            "variant",
            "ditEncoding",
            "textEncoderEncoding",
            "autoencoderEncoding",
        ],
    },
    ModelKind {
        id: "music-analysis",
        roles: &[
            "separation",
            "beats",
            "notes",
            "chords",
            "chordTable",
            "pitch",
        ],
        options: &[],
    },
    ModelKind {
        id: "lyrics",
        roles: &["model"],
        options: &[],
    },
    ModelKind {
        id: "vocal-separation",
        roles: &["separation", "config"],
        options: &[],
    },
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PackModel {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub version: String,
    pub description: String,
    pub runtime: String,
    pub files: BTreeMap<String, String>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub options: BTreeMap<String, String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub attribution: Option<String>,
}

pub(crate) fn runnable_models(
    models: &[PackModel],
    available: &dyn Fn(&str) -> bool,
) -> Vec<PackModel> {
    models
        .iter()
        .filter(|model| available(&model.runtime))
        .cloned()
        .collect()
}

pub(crate) fn license_allowed(id: &str, pack: &str) -> bool {
    ALLOWED_LICENSES.contains(&id) || LICENSE_EXCEPTIONS.contains(&(id, pack))
}

pub(crate) fn license_needs_acceptance(id: &str) -> bool {
    LICENSE_EXCEPTIONS.iter().any(|(license, _)| *license == id)
}

pub(super) fn validate_models(manifest: &PackManifest) -> Result<(), String> {
    let has_models = !manifest.models.is_empty();
    let kinds = [
        !manifest.instruments.is_empty(),
        has_models,
        !manifest.gear.is_empty(),
    ];

    if kinds.iter().filter(|present| **present).count() != 1 {
        return Err("a pack lists instruments, models or gear, exactly one of them".into());
    }

    if manifest.models.len() > MAX_MODELS {
        return Err(format!("pack has more than {MAX_MODELS} models"));
    }

    let file_paths: BTreeSet<&str> = manifest
        .files
        .iter()
        .map(|file| file.path.as_str())
        .collect();
    let mut referenced = BTreeSet::new();
    let mut ids = BTreeSet::new();

    for model in &manifest.models {
        validate_model(manifest, model, &file_paths)?;

        if !ids.insert(model.id.as_str()) {
            return Err(format!("duplicate model id `{}`", model.id));
        }

        referenced.extend(model.files.values().map(String::as_str));
    }

    for file in &manifest.files {
        if let Some(model) = &file.model {
            if !ids.contains(model.as_str()) {
                return Err(format!(
                    "`{}` belongs to an unknown model `{model}`",
                    file.path
                ));
            }
        }

        let extension = extension_of(&file.path);
        let model_file = MODEL_EXTENSIONS.contains(&extension.as_str());

        if model_file && !has_models {
            return Err(format!("`{}` belongs in a model pack", file.path));
        }

        let document = extension == "md" || extension == "txt";

        if has_models && !document && !referenced.contains(file.path.as_str()) {
            return Err(format!(
                "model pack file `{}` is not used by any model",
                file.path
            ));
        }
    }

    Ok(())
}

fn validate_model(
    manifest: &PackManifest,
    model: &PackModel,
    file_paths: &BTreeSet<&str>,
) -> Result<(), String> {
    let id = &model.id;

    if !id.starts_with(&format!("{}/", manifest.id)) || id.len() > 96 {
        return Err(format!(
            "model `{id}` must be namespaced under pack `{}`",
            manifest.id
        ));
    }

    let kind = KINDS
        .iter()
        .find(|kind| kind.id == model.kind)
        .ok_or_else(|| format!("model `{id}` has unknown kind `{}`", model.kind))?;

    validate_text(&model.name, "model name", 96)?;
    validate_text(&model.version, "model version", 32)?;
    validate_text(&model.description, "model description", 240)?;

    if let Some(attribution) = &model.attribution {
        validate_text(attribution, "model attribution", 120)?;
    }

    if nodaw_models::runtime::of_kind(&model.kind) != Some(model.runtime.as_str()) {
        return Err(format!(
            "model `{id}` must name the runtime of its kind, not `{}`",
            model.runtime
        ));
    }

    let roles: BTreeSet<&str> = model.files.keys().map(String::as_str).collect();

    if roles != kind.roles.iter().copied().collect() {
        return Err(format!(
            "model `{id}` must name exactly the files {:?}",
            kind.roles
        ));
    }

    for path in model.files.values() {
        require_listed(id, path, file_paths)?;
    }

    let options: BTreeSet<&str> = model.options.keys().map(String::as_str).collect();

    if options != kind.options.iter().copied().collect() {
        return Err(format!(
            "model `{id}` must set exactly the options {:?}",
            kind.options
        ));
    }

    for value in model.options.values() {
        let plain = !value.is_empty()
            && value.len() <= 32
            && value.bytes().all(|byte| {
                byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-' || byte == b'_'
            });

        if !plain {
            return Err(format!(
                "model `{id}` has an invalid option value `{value}`"
            ));
        }
    }

    Ok(())
}

fn require_listed(id: &str, path: &str, file_paths: &BTreeSet<&str>) -> Result<(), String> {
    if !file_paths.contains(path) {
        return Err(format!(
            "model `{id}` references `{path}`, which is not in the file list"
        ));
    }

    Ok(())
}

fn extension_of(path: &str) -> String {
    std::path::Path::new(path)
        .extension()
        .and_then(|value| value.to_str())
        .map(str::to_ascii_lowercase)
        .unwrap_or_default()
}

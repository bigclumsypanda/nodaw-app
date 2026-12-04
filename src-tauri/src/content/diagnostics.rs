use std::fs;
use std::path::Path;

use serde::{Deserialize, Serialize};

use nodaw_dsp::sampler::sfizz::SfizzInstrument;
use nodaw_dsp::sampler::SamplerMode;

use super::manifest::PackManifest;

pub const DIAGNOSTICS_FILE: &str = ".nodaw-diagnostics.json";

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct StoredDiagnostics {
    manifest_hash: String,
    warnings: Vec<String>,
}

pub struct PackDiagnostics;

impl PackDiagnostics {
    pub fn refresh(content_root: &Path, pack: &Path, manifest: &PackManifest) -> Vec<String> {
        let warnings = Self::inspect(content_root, pack, manifest);

        if let Ok(manifest_hash) = manifest.pack_hash() {
            let stored = StoredDiagnostics {
                manifest_hash,
                warnings: warnings.clone(),
            };

            if let Ok(text) = serde_json::to_vec_pretty(&stored) {
                let _ = fs::write(pack.join(DIAGNOSTICS_FILE), text);
            }
        }

        warnings
    }

    pub fn stored(pack: &Path, manifest_hash: &str) -> Vec<String> {
        let Ok(text) = fs::read(pack.join(DIAGNOSTICS_FILE)) else {
            return Vec::new();
        };

        match serde_json::from_slice::<StoredDiagnostics>(&text) {
            Ok(stored) if stored.manifest_hash == manifest_hash => stored.warnings,
            _ => Vec::new(),
        }
    }

    fn inspect(content_root: &Path, pack: &Path, manifest: &PackManifest) -> Vec<String> {
        let mut warnings = Vec::new();

        for instrument in manifest
            .instruments
            .iter()
            .filter(|instrument| instrument.path.ends_with(".sfz"))
        {
            let layers = instrument
                .articulations
                .iter()
                .flatten()
                .filter_map(|(name, entry)| {
                    entry
                        .path
                        .as_ref()
                        .map(|path| (format!("{} ({name})", instrument.id), path))
                });

            for (label, path) in
                std::iter::once((instrument.id.clone(), &instrument.path)).chain(layers)
            {
                if let Some(warning) = Self::inspect_sfz(content_root, &pack.join(path), &label) {
                    warnings.push(warning);
                }
            }
        }

        warnings
    }

    fn inspect_sfz(content_root: &Path, sfz: &Path, label: &str) -> Option<String> {
        match SfizzInstrument::load_with_mode(sfz, content_root, 48_000.0, SamplerMode::Export, 0.0)
        {
            Ok(voice) => {
                let ignored: Vec<String> = voice
                    .unknown_opcodes()
                    .into_iter()
                    .filter(|opcode| !Self::is_cosmetic(opcode))
                    .collect();

                (!ignored.is_empty())
                    .then(|| format!("{label}: the sampler ignores {}", ignored.join(", ")))
            }
            Err(error) => Some(format!("{label}: the sampler cannot load it ({error})")),
        }
    }

    fn is_cosmetic(opcode: &str) -> bool {
        opcode.ends_with("_label") || opcode.starts_with("label_") || opcode.starts_with("sw_label")
    }
}

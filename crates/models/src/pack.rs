use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use serde::Deserialize;

use crate::music::{LyricsFiles, MusicAnalysisFiles, VocalSeparationFiles};
use crate::perception::PerceptionFiles;
use crate::runtime;
use crate::sfx::SfxGeneratorFiles;

pub const KIND_PERCEPTION: &str = "perception";
pub const KIND_SFX_GENERATOR: &str = "sfx-generator";
pub const KIND_MUSIC_ANALYSIS: &str = "music-analysis";
pub const KIND_LYRICS: &str = "lyrics";
pub const KIND_VOCAL_SEPARATION: &str = "vocal-separation";

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PackModelEntry {
    pub id: String,
    pub kind: String,
    pub version: String,
    pub runtime: String,
    pub files: BTreeMap<String, String>,
    #[serde(default)]
    pub options: BTreeMap<String, String>,
}

#[derive(Deserialize)]
struct ManifestModels {
    #[serde(default)]
    models: Vec<PackModelEntry>,
}

pub fn read_models(pack_dir: &Path) -> Result<Vec<PackModelEntry>, String> {
    let path = pack_dir.join("pack.json");
    let text = std::fs::read_to_string(&path)
        .map_err(|error| format!("cannot read {}: {error}", path.display()))?;
    let manifest: ManifestModels = serde_json::from_str(&text)
        .map_err(|error| format!("invalid {}: {error}", path.display()))?;

    Ok(manifest.models)
}

pub fn find_model(pack_dir: &Path, kind: &str) -> Result<PackModelEntry, String> {
    read_models(pack_dir)?
        .into_iter()
        .find(|entry| entry.kind == kind)
        .ok_or_else(|| format!("{} has no `{kind}` model", pack_dir.display()))
}

pub fn find_runnable_model(pack_dir: &Path, kind: &str) -> Result<PackModelEntry, String> {
    let entry = find_model(pack_dir, kind)?;

    entry.runtime_path()?;

    Ok(entry)
}

impl PackModelEntry {
    pub fn runtime_path(&self) -> Result<PathBuf, String> {
        runtime::path(&self.runtime)
    }

    fn file(&self, pack_dir: &Path, role: &str) -> Result<PathBuf, String> {
        self.files
            .get(role)
            .map(|relative| pack_dir.join(relative))
            .ok_or_else(|| format!("model `{}` lacks its `{role}` file", self.id))
    }

    fn option(&self, name: &str) -> Result<String, String> {
        self.options
            .get(name)
            .cloned()
            .ok_or_else(|| format!("model `{}` lacks its `{name}` option", self.id))
    }

    pub fn perception_files(&self, pack_dir: &Path) -> Result<PerceptionFiles, String> {
        Ok(PerceptionFiles {
            runtime: self.runtime_path()?,
            aesthetics: self.file(pack_dir, "aesthetics")?,
            aesthetics_config: self.file(pack_dir, "aestheticsConfig")?,
            clap_audio: self.file(pack_dir, "clapAudio")?,
            clap_text: self.file(pack_dir, "clapText")?,
            clap_tokenizer: self.file(pack_dir, "clapTokenizer")?,
        })
    }

    pub fn music_analysis_files(&self, pack_dir: &Path) -> Result<MusicAnalysisFiles, String> {
        Ok(MusicAnalysisFiles {
            runtime: self.runtime_path()?,
            separation: self.file(pack_dir, "separation")?,
            beats: self.file(pack_dir, "beats")?,
            notes: self.file(pack_dir, "notes")?,
            chords: self.file(pack_dir, "chords")?,
            chord_table: self.file(pack_dir, "chordTable")?,
            pitch: self.file(pack_dir, "pitch")?,
        })
    }

    pub fn vocal_separation_files(&self, pack_dir: &Path) -> Result<VocalSeparationFiles, String> {
        Ok(VocalSeparationFiles {
            runtime: self.runtime_path()?,
            separation: self.file(pack_dir, "separation")?,
            config: self.file(pack_dir, "config")?,
        })
    }

    pub fn lyrics_files(&self, pack_dir: &Path) -> Result<LyricsFiles, String> {
        Ok(LyricsFiles {
            runtime: self.runtime_path()?,
            model: self.file(pack_dir, "model")?,
        })
    }

    pub fn sfx_generator_files(&self, pack_dir: &Path) -> Result<SfxGeneratorFiles, String> {
        let dit = self.file(pack_dir, "dit")?;
        let models_dir = dit
            .parent()
            .map(Path::to_path_buf)
            .ok_or("the DiT path has no folder")?;

        for role in ["autoencoder", "conditioner", "textEncoder", "vocab"] {
            if self.file(pack_dir, role)?.parent() != Some(models_dir.as_path()) {
                return Err(format!(
                    "model `{}`: `{role}` must sit next to the DiT",
                    self.id
                ));
            }
        }

        Ok(SfxGeneratorFiles {
            runtime: self.runtime_path()?,
            models_dir,
            variant: self.option("variant")?,
            dit_encoding: self.option("ditEncoding")?,
            text_encoder_encoding: self.option("textEncoderEncoding")?,
            autoencoder_encoding: self.option("autoencoderEncoding")?,
        })
    }
}

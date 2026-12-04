mod clean_vocals;
mod generation;
mod music_analysis;

use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};

use nodaw_models::pack::{find_model, PackModelEntry, KIND_PERCEPTION};
use nodaw_models::perception::{PerceptionModels, PerceptualScores};
use serde::Serialize;

pub use clean_vocals::file_name as clean_vocal_file_name;
pub use generation::{GeneratedSfx, SfxGenerationRequest};
pub use music_analysis::{AnalysisProgress, AnalysisStatus, MusicAnalysisQueue, Notify};

use crate::content::store::ContentStore;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelIdentity {
    pub pack_id: String,
    pub pack_version: String,
    pub model_id: String,
    pub model_version: String,
    pub attribution: Option<String>,
}

struct InstalledModel {
    directory: PathBuf,
    hash: String,
    entry: PackModelEntry,
    identity: ModelIdentity,
}

struct Loaded<T> {
    hash: String,
    identity: ModelIdentity,
    model: T,
}

#[derive(Default)]
pub struct ModelServices {
    perception: Mutex<Option<Loaded<PerceptionModels>>>,
    generator: Arc<Mutex<Option<Loaded<nodaw_models::sfx::SfxGenerator>>>>,
    generation: generation::GenerationSlot,
}

impl ModelServices {
    pub fn perceptual_scores(
        &self,
        content_root: &Path,
        stereo: &[f32],
        describe: &[String],
        cancel: &AtomicBool,
    ) -> Result<(PerceptualScores, ModelIdentity), String> {
        let installed = installed_model(content_root, KIND_PERCEPTION)?;
        let mut slot = self
            .perception
            .lock()
            .map_err(|_| "perception lock is poisoned".to_owned())?;

        if slot.as_ref().map(|loaded| &loaded.hash) != Some(&installed.hash) {
            *slot = None;

            let files = installed.entry.perception_files(&installed.directory)?;

            *slot = Some(Loaded {
                hash: installed.hash.clone(),
                identity: installed.identity.clone(),
                model: PerceptionModels::load(&files)?,
            });
        }

        let loaded = slot.as_mut().expect("loaded above");
        let scores = loaded.model.score_cancellable(stereo, describe, cancel)?;

        Ok((scores, loaded.identity.clone()))
    }

    pub fn forget(&self) {
        if let Ok(mut slot) = self.perception.lock() {
            *slot = None;
        }

        if let Ok(mut slot) = self.generator.lock() {
            *slot = None;
        }
    }
}

fn installed_model(content_root: &Path, kind: &str) -> Result<InstalledModel, String> {
    let packs = ContentStore::new(content_root.to_path_buf()).list()?;
    let pack = packs
        .into_iter()
        .find(|pack| pack.error.is_none() && pack.models.iter().any(|model| model.kind == kind))
        .ok_or_else(|| format!("no {kind} model pack is installed"))?;
    let directory = PathBuf::from(&pack.path);
    let entry = find_model(&directory, kind)?;
    let model = pack
        .models
        .iter()
        .find(|model| model.kind == kind)
        .expect("found above");
    let identity = ModelIdentity {
        pack_id: pack.id.clone(),
        pack_version: pack.version.clone(),
        model_id: model.id.clone(),
        model_version: model.version.clone(),
        attribution: model.attribution.clone(),
    };

    Ok(InstalledModel {
        directory,
        hash: pack.hash,
        entry,
        identity,
    })
}

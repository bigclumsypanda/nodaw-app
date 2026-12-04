pub mod cache;
pub mod instrument;
pub mod level;
pub mod library;
pub mod note_routing;
pub(crate) mod pack_files;
pub mod sfz;
pub mod sfz_refs;
pub mod wav;

pub const SFIZZ: &str = "sfizz";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SamplerMode {
    Live,
    LiveLight,
    Export,
}

#[cfg(feature = "sfizz")]
pub mod sfizz;
#[cfg(feature = "sfizz")]
mod sfizz_layers;

#[cfg(not(feature = "sfizz"))]
pub mod sfizz {
    use std::path::Path;

    use crate::plan::InstrumentPlan;
    use crate::traits::{Instrument, InstrumentFactory};

    use super::{SamplerFactory, SamplerParams, SfizzParams, SAMPLER};

    pub fn create(
        plan: &InstrumentPlan,
        content_root: Option<&Path>,
        sample_rate: f32,
    ) -> Result<Box<dyn Instrument>, String> {
        let params: SfizzParams = serde_json::from_value(plan.params.clone())
            .map_err(|error| format!("invalid sfizz params: {error}"))?;

        if params
            .layers
            .iter()
            .any(|layer| layer.reverse != Some(true))
        {
            return Err("articulation layers need the native sfizz engine".into());
        }

        let portable = InstrumentPlan {
            kind: SAMPLER.into(),
            gain_db: plan.gain_db,
            params: serde_json::to_value(SamplerParams { path: params.path })
                .map_err(|error| error.to_string())?,
        };

        SamplerFactory::new(content_root.map(Path::to_path_buf)).create(&portable, sample_rate)
    }

    pub fn create_with_mode(
        plan: &InstrumentPlan,
        content_root: Option<&Path>,
        sample_rate: f32,
        _mode: super::SamplerMode,
    ) -> Result<Box<dyn Instrument>, String> {
        create(plan, content_root, sample_rate)
    }
}

use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::plan::InstrumentPlan;
use crate::traits::{Instrument, InstrumentFactory};

pub use instrument::SamplerInstrument;
pub use sfz::{parse_sfz, resolve_sample, SfzError, SfzRegion};

pub const SAMPLER: &str = "sampler";

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct SamplerParams {
    pub path: String,
}

pub const MAX_SFIZZ_LAYERS: usize = 16;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct SfizzParams {
    pub path: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub layers: Vec<SfizzLayer>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct SfizzLayer {
    pub path: String,
    pub gain_db: f32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub reverse: Option<bool>,
}

pub fn sampler_plan(path: impl Into<String>, gain_db: f32) -> InstrumentPlan {
    InstrumentPlan {
        kind: SAMPLER.into(),
        gain_db,
        params: serde_json::to_value(SamplerParams { path: path.into() })
            .expect("sampler params serialize"),
    }
}

pub struct SamplerFactory {
    content_root: Option<PathBuf>,
}

impl SamplerFactory {
    pub fn new(content_root: Option<PathBuf>) -> Self {
        Self { content_root }
    }
}

impl InstrumentFactory for SamplerFactory {
    fn create(
        &self,
        plan: &InstrumentPlan,
        sample_rate: f32,
    ) -> Result<Box<dyn Instrument>, String> {
        if plan.kind != SAMPLER {
            return Err(format!("unknown instrument kind `{}`", plan.kind));
        }

        let params: SamplerParams = serde_json::from_value(plan.params.clone())
            .map_err(|error| format!("invalid sampler params: {error}"))?;

        sfz::validate_sample_path(&params.path)?;

        if library::PackFileLibrary::is_registered(&params.path) {
            return Ok(Box::new(SamplerInstrument::load_registered(
                &params.path,
                plan.gain_db,
                sample_rate,
            )?));
        }

        let Some(root) = &self.content_root else {
            return Err("sampler sounds need a content root".into());
        };

        let path = root.join(&params.path);

        Ok(Box::new(SamplerInstrument::load(
            &path,
            root,
            plan.gain_db,
            sample_rate,
        )?))
    }
}

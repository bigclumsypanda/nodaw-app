pub mod fixture;
mod instrument;
mod library;

use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::plan::InstrumentPlan;
use crate::traits::{Instrument, InstrumentFactory};

pub use instrument::SoundFontInstrument;
pub use library::{SoundFontLibrary, SoundFontPreset, MAX_SOUNDFONT_BYTES};

pub const SOUNDFONT: &str = "soundfont";

pub const DRUM_BANK: u16 = 128;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct SoundFontParams {
    pub path: String,
    pub bank: u16,
    pub program: u8,
}

pub fn soundfont_plan(
    path: impl Into<String>,
    bank: u16,
    program: u8,
    gain_db: f32,
) -> InstrumentPlan {
    InstrumentPlan {
        kind: SOUNDFONT.into(),
        gain_db,
        params: serde_json::to_value(SoundFontParams {
            path: path.into(),
            bank,
            program,
        })
        .expect("soundfont params serialize"),
    }
}

pub struct SoundFontFactory {
    content_root: Option<PathBuf>,
}

impl SoundFontFactory {
    pub fn new(content_root: Option<PathBuf>) -> Self {
        Self { content_root }
    }
}

impl InstrumentFactory for SoundFontFactory {
    fn create(
        &self,
        plan: &InstrumentPlan,
        sample_rate: f32,
    ) -> Result<Box<dyn Instrument>, String> {
        if plan.kind != SOUNDFONT {
            return Err(format!("unknown instrument kind `{}`", plan.kind));
        }

        let params: SoundFontParams = serde_json::from_value(plan.params.clone())
            .map_err(|error| format!("invalid soundfont params: {error}"))?;
        let bank = SoundFontLibrary::resolve(&params.path, self.content_root.as_deref())?;

        Ok(Box::new(SoundFontInstrument::new(
            &bank,
            &params,
            plan.gain_db,
            sample_rate,
        )?))
    }
}

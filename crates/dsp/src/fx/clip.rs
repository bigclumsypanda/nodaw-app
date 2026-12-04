use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::dsp::gain_from_db;
use crate::traits::Effect;

pub const SOFT_CLIP: &str = "softClip";

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct SoftClipParams {
    pub ceiling_db: f32,
    pub knee_db: f32,
}

pub(crate) struct SoftClipEffect {
    threshold: f32,
    span: f32,
}

impl SoftClipEffect {
    pub(crate) fn new(params: &SoftClipParams) -> Result<Self, String> {
        if !(-6.0..=0.0).contains(&params.ceiling_db) || !params.ceiling_db.is_finite() {
            return Err("softClip ceilingDb must be within -6..0".into());
        }

        if !(0.5..=6.0).contains(&params.knee_db) || !params.knee_db.is_finite() {
            return Err("softClip kneeDb must be within 0.5..6".into());
        }

        let ceiling = gain_from_db(params.ceiling_db);
        let threshold = gain_from_db(params.ceiling_db - params.knee_db);

        Ok(Self {
            threshold,
            span: ceiling - threshold,
        })
    }

    fn shape(&self, sample: f32) -> f32 {
        let magnitude = sample.abs();

        if magnitude <= self.threshold {
            return sample;
        }

        (self.threshold + self.span * libm::tanhf((magnitude - self.threshold) / self.span))
            .copysign(sample)
    }
}

impl Effect for SoftClipEffect {
    fn render(&mut self, input: &[f32], output: &mut [f32], frames: usize, _sample_rate: f32) {
        for index in 0..frames * 2 {
            output[index] = self.shape(input[index]);
        }
    }

    fn reset(&mut self) {}

    fn adopt(&mut self, next: &mut dyn Effect) -> bool {
        let Some(next) = next.as_any_mut().and_then(|any| any.downcast_mut::<Self>()) else {
            return false;
        };

        self.threshold = next.threshold;
        self.span = next.span;

        true
    }

    fn as_any_mut(&mut self) -> Option<&mut dyn std::any::Any> {
        Some(self)
    }
}

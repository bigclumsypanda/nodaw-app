use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::traits::Effect;

pub const GRANULAR: &str = "granular";

pub const GRANULAR_BLOCK: usize = 48;
pub const GRANULAR_LATENCY_FRAMES: u32 =
    (GRANULAR_BLOCK + 2 * crate::dsp::rational::GROUP_DELAY_48K) as u32;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct GranularParams {
    pub position: f32,
    pub size: f32,
    pub pitch: f32,
    pub density: f32,
    pub texture: f32,
    pub mix: f32,
    pub spread: f32,
    pub feedback: f32,
    pub reverb: f32,
    #[serde(default)]
    pub freeze: bool,
}

impl Default for GranularParams {
    fn default() -> Self {
        Self {
            position: 0.5,
            size: 0.6,
            pitch: 0.0,
            density: 0.65,
            texture: 0.6,
            mix: 0.4,
            spread: 0.7,
            feedback: 0.3,
            reverb: 0.3,
            freeze: false,
        }
    }
}

impl GranularParams {
    pub fn validate(&self) -> Result<(), String> {
        for (name, value, low, high) in [
            ("position", self.position, 0.0, 1.0),
            ("size", self.size, 0.0, 1.0),
            ("pitch", self.pitch, -24.0, 24.0),
            ("density", self.density, 0.0, 1.0),
            ("texture", self.texture, 0.0, 1.0),
            ("mix", self.mix, 0.0, 1.0),
            ("spread", self.spread, 0.0, 1.0),
            ("feedback", self.feedback, 0.0, 1.0),
            ("reverb", self.reverb, 0.0, 1.0),
        ] {
            if !value.is_finite() || !(low..=high).contains(&value) {
                return Err(format!("granular {name} must be within {low}..{high}"));
            }
        }

        Ok(())
    }
}

pub(crate) fn create(params: &GranularParams, sample_rate: f32) -> Result<Box<dyn Effect>, String> {
    params.validate()?;

    #[cfg(feature = "native-fx")]
    {
        let _ = sample_rate;

        super::granular_native::GranularEffect::new(params)
            .map(|effect| Box::new(effect) as Box<dyn Effect>)
    }

    #[cfg(not(feature = "native-fx"))]
    {
        stand_in::create(params, sample_rate)
    }
}

#[cfg(not(feature = "native-fx"))]
mod stand_in {
    use super::{GranularParams, GRANULAR};
    use crate::fx::chorus::{ChorusEffect, ChorusParams};
    use crate::traits::Effect;

    struct StandIn(ChorusEffect);

    impl Effect for StandIn {
        fn render(&mut self, input: &[f32], output: &mut [f32], frames: usize, sample_rate: f32) {
            self.0.render(input, output, frames, sample_rate);
        }

        fn reset(&mut self) {
            self.0.reset();
        }

        fn substitutes_for(&self) -> Option<&'static str> {
            Some(GRANULAR)
        }
    }

    pub(super) fn create(
        params: &GranularParams,
        sample_rate: f32,
    ) -> Result<Box<dyn Effect>, String> {
        let chorus = ChorusParams {
            voices: 4,
            rate_hz: 0.3,
            depth_ms: 12.0,
            spread: params.spread,
            mix: params.mix,
        };

        Ok(Box::new(StandIn(ChorusEffect::new(&chorus, sample_rate)?)))
    }
}

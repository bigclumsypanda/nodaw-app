pub mod airwindows;
pub mod bitcrush;
pub mod cab;
pub mod chorus;
pub mod clip;
pub mod compressor;
pub mod delay;
pub mod eq;
pub mod filter;
pub mod gate;
pub mod granular;
#[cfg(feature = "native-fx")]
mod granular_native;
pub mod image;
pub mod limiter;
pub mod loudness;
pub mod reverb;
mod reverb_faust;
#[cfg(feature = "native-fx")]
mod reverb_native;
pub mod reverb_spaces;
pub mod saturation;
pub mod stutter;
pub mod tapestop;
pub mod transient;
pub mod tremolo;

use serde_json::Value;

use crate::plan::InsertPlan;
use crate::traits::{Effect, EffectFactory};

pub use airwindows::{AirwindowsParams, AIRWINDOWS};
pub use bitcrush::{BitcrushParams, BITCRUSH};
pub use cab::{CabInfo, CabLibrary, CabParams, CAB};
pub use chorus::{ChorusParams, CHORUS};
pub use clip::{SoftClipParams, SOFT_CLIP};
pub use compressor::{CompressorParams, COMPRESSOR};
pub use delay::{DelayFxParams, DelaySync, DELAY};
pub use eq::{Eq3Params, HpfParams, PeqBand, PeqParams, PeqShape, EQ3, HPF, PEQ};
pub use filter::{ChannelFilterMode, ChannelFilterParams, FILTER};
pub use gate::{GateParams, GATE};
pub use granular::{GranularParams, GRANULAR};
pub use image::{StereoImageParams, STEREO_IMAGE};
pub use limiter::{LimiterParams, LIMITER};
pub use loudness::{LoudnessGainParams, LOUDNESS_GAIN};
pub use reverb::{ReverbParams, REVERB};
pub use reverb_spaces::ReverbSpace;
pub use saturation::{SaturationParams, SATURATION};
pub use stutter::{StutterMode, StutterParams, StutterRate, STUTTER};
pub use tapestop::{TapestopParams, TapestopStop, TAPESTOP};
pub use transient::{TransientParams, TRANSIENT};
pub use tremolo::{TremoloParams, TREMOLO};

pub struct StarterEffectFactory;

impl StarterEffectFactory {
    fn build(
        &self,
        plan: &InsertPlan,
        sample_rate: f32,
    ) -> Option<Result<Box<dyn Effect>, String>> {
        match plan.kind.as_str() {
            HPF => Some(parse::<HpfParams>(plan).and_then(|params| {
                eq::HpfEffect::new(&params, sample_rate)
                    .map(|effect| Box::new(effect) as Box<dyn Effect>)
            })),
            EQ3 => Some(parse::<Eq3Params>(plan).and_then(|params| {
                eq::Eq3Effect::new(&params, sample_rate)
                    .map(|effect| Box::new(effect) as Box<dyn Effect>)
            })),
            PEQ => Some(parse::<PeqParams>(plan).and_then(|params| {
                eq::PeqEffect::new(&params, sample_rate)
                    .map(|effect| Box::new(effect) as Box<dyn Effect>)
            })),
            COMPRESSOR => Some(parse::<CompressorParams>(plan).and_then(|params| {
                compressor::CompressorEffect::new(&params, sample_rate)
                    .map(|effect| Box::new(effect) as Box<dyn Effect>)
            })),
            REVERB => Some(parse::<ReverbParams>(plan).and_then(|params| {
                reverb::ReverbEffect::new(&params, sample_rate)
                    .map(|effect| Box::new(effect) as Box<dyn Effect>)
            })),
            DELAY => Some(parse::<DelayFxParams>(plan).and_then(|params| {
                delay::DelayFx::new(&params, sample_rate)
                    .map(|effect| Box::new(effect) as Box<dyn Effect>)
            })),
            LIMITER => Some(parse::<LimiterParams>(plan).and_then(|params| {
                limiter::LimiterEffect::new(&params, sample_rate)
                    .map(|effect| Box::new(effect) as Box<dyn Effect>)
            })),
            LOUDNESS_GAIN => Some(parse::<LoudnessGainParams>(plan).and_then(|params| {
                loudness::LoudnessGainEffect::new(&params, sample_rate)
                    .map(|effect| Box::new(effect) as Box<dyn Effect>)
            })),
            STEREO_IMAGE => Some(parse::<StereoImageParams>(plan).and_then(|params| {
                image::StereoImageEffect::new(&params, sample_rate)
                    .map(|effect| Box::new(effect) as Box<dyn Effect>)
            })),
            SOFT_CLIP => Some(parse::<SoftClipParams>(plan).and_then(|params| {
                clip::SoftClipEffect::new(&params).map(|effect| Box::new(effect) as Box<dyn Effect>)
            })),
            SATURATION => Some(parse::<SaturationParams>(plan).and_then(|params| {
                saturation::SaturationEffect::new(&params, sample_rate)
                    .map(|effect| Box::new(effect) as Box<dyn Effect>)
            })),
            TRANSIENT => Some(parse::<TransientParams>(plan).and_then(|params| {
                transient::TransientEffect::new(&params, sample_rate)
                    .map(|effect| Box::new(effect) as Box<dyn Effect>)
            })),
            CHORUS => Some(parse::<ChorusParams>(plan).and_then(|params| {
                chorus::ChorusEffect::new(&params, sample_rate)
                    .map(|effect| Box::new(effect) as Box<dyn Effect>)
            })),
            TREMOLO => Some(parse::<TremoloParams>(plan).and_then(|params| {
                tremolo::TremoloEffect::new(&params, sample_rate)
                    .map(|effect| Box::new(effect) as Box<dyn Effect>)
            })),
            GRANULAR => Some(
                parse::<GranularParams>(plan)
                    .and_then(|params| granular::create(&params, sample_rate)),
            ),
            AIRWINDOWS => Some(
                parse::<AirwindowsParams>(plan)
                    .and_then(|params| airwindows::create(&params, sample_rate)),
            ),
            CAB => Some(parse::<CabParams>(plan).and_then(|params| {
                cab::CabEffect::new(&params, sample_rate)
                    .map(|effect| Box::new(effect) as Box<dyn Effect>)
            })),
            FILTER => Some(parse::<ChannelFilterParams>(plan).and_then(|params| {
                filter::ChannelFilterEffect::new(&params, sample_rate)
                    .map(|effect| Box::new(effect) as Box<dyn Effect>)
            })),
            GATE => Some(parse::<GateParams>(plan).and_then(|params| {
                gate::GateEffect::new(&params, sample_rate)
                    .map(|effect| Box::new(effect) as Box<dyn Effect>)
            })),
            BITCRUSH => Some(parse::<BitcrushParams>(plan).and_then(|params| {
                bitcrush::BitcrushEffect::new(&params)
                    .map(|effect| Box::new(effect) as Box<dyn Effect>)
            })),
            STUTTER => Some(parse::<StutterParams>(plan).and_then(|params| {
                stutter::StutterEffect::new(&params, sample_rate)
                    .map(|effect| Box::new(effect) as Box<dyn Effect>)
            })),
            TAPESTOP => Some(parse::<TapestopParams>(plan).and_then(|params| {
                tapestop::TapestopEffect::new(&params)
                    .map(|effect| Box::new(effect) as Box<dyn Effect>)
            })),
            crate::amp::AMP => Some(
                parse::<crate::amp::AmpParams>(plan).and_then(|params| crate::amp::create(&params)),
            ),
            _ => None,
        }
    }
}

impl EffectFactory for StarterEffectFactory {
    fn create(&self, plan: &InsertPlan, sample_rate: f32) -> Result<Box<dyn Effect>, String> {
        match self.build(plan, sample_rate) {
            Some(result) => result,
            None => crate::effects::TestEffectFactory.create(plan, sample_rate),
        }
    }
}

fn parse<T: serde::de::DeserializeOwned>(plan: &InsertPlan) -> Result<T, String> {
    serde_json::from_value::<T>(plan.params.clone())
        .map_err(|error| format!("invalid {} params: {error}", plan.kind))
}

pub fn params_value<T: serde::Serialize>(params: &T) -> Value {
    serde_json::to_value(params).expect("fx params serialize")
}

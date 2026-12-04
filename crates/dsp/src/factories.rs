use std::path::PathBuf;
use std::sync::Arc;

use crate::instruments::TestInstrumentFactory;
use crate::plan::{InsertPlan, InstrumentPlan};
use crate::sampler::SamplerMode;
use crate::traits::{Effect, EffectFactory, Instrument, InstrumentFactory};

pub struct DefaultInstrumentFactory {
    content_root: Option<PathBuf>,
    sampler_mode: SamplerMode,
}

impl DefaultInstrumentFactory {
    pub fn new(content_root: Option<PathBuf>) -> Self {
        Self {
            content_root,
            sampler_mode: SamplerMode::Live,
        }
    }

    pub fn light(content_root: Option<PathBuf>) -> Self {
        Self {
            content_root,
            sampler_mode: SamplerMode::LiveLight,
        }
    }

    pub fn exporting(content_root: Option<PathBuf>) -> Self {
        Self {
            content_root,
            sampler_mode: SamplerMode::Export,
        }
    }
}

impl Default for DefaultInstrumentFactory {
    fn default() -> Self {
        Self::new(None)
    }
}

impl InstrumentFactory for DefaultInstrumentFactory {
    fn create(
        &self,
        plan: &InstrumentPlan,
        sample_rate: f32,
    ) -> Result<Box<dyn Instrument>, String> {
        match plan.kind.as_str() {
            crate::synth::SYNTH => crate::synth::SynthFactory.create(plan, sample_rate),
            crate::drums::DRUM => crate::drums::DrumFactory.create(plan, sample_rate),
            crate::wavetable::WAVETABLE => {
                crate::wavetable::WavetableFactory.create(plan, sample_rate)
            }
            crate::patch::PATCH => {
                crate::patch::PatchFactory::new(self.content_root.clone()).create(plan, sample_rate)
            }
            crate::zzfx::ZZFX => crate::zzfx::ZzfxFactory.create(plan, sample_rate),
            #[cfg(feature = "plaits")]
            crate::plaits::PLAITS => crate::plaits::PlaitsFactory.create(plan, sample_rate),
            #[cfg(feature = "plaits")]
            crate::dx::DX => crate::dx::DxFactory.create(plan, sample_rate),
            crate::rings::RINGS => crate::rings::RingsFactory.create(plan, sample_rate),
            crate::elements::ELEMENTS => crate::elements::ElementsFactory.create(plan, sample_rate),
            crate::plugin::CLAP => {
                crate::plugin::ClapPluginParams::parse(&plan.params)?;

                Ok(Box::new(crate::plugin::UnavailableInstrument::default()))
            }
            crate::stem::STEM => crate::stem::StemFactory.create(plan, sample_rate),
            crate::clip::CLIP => crate::clip::ClipFactory.create(plan, sample_rate),
            crate::vinyl::VINYL => {
                crate::vinyl::VinylInstrument::load(plan, |path| self.sample(path), self)
                    .map(|deck| Box::new(deck) as Box<dyn Instrument>)
            }
            crate::sampler::SAMPLER => {
                crate::sampler::SamplerFactory::new(self.content_root.clone())
                    .create(plan, sample_rate)
            }
            crate::soundfont::SOUNDFONT => {
                crate::soundfont::SoundFontFactory::new(self.content_root.clone())
                    .create(plan, sample_rate)
            }
            crate::sampler::SFIZZ => self.sfizz(plan, sample_rate),
            crate::drums::kit::KIT => self.kit(plan, sample_rate),
            _ => TestInstrumentFactory.create(plan, sample_rate),
        }
    }

    fn sample(&self, path: &str) -> Result<Arc<crate::sampler::wav::SampleData>, String> {
        crate::vinyl::source_sample(self.content_root.as_deref(), path)
    }
}

impl DefaultInstrumentFactory {
    fn sfizz(
        &self,
        plan: &InstrumentPlan,
        sample_rate: f32,
    ) -> Result<Box<dyn Instrument>, String> {
        let registered = serde_json::from_value::<crate::sampler::SfizzParams>(plan.params.clone())
            .ok()
            .filter(|params| {
                params.layers.is_empty()
                    && crate::sampler::library::PackFileLibrary::is_registered(&params.path)
            });

        if let Some(params) = registered {
            return Ok(Box::new(
                crate::sampler::SamplerInstrument::load_registered(
                    &params.path,
                    plan.gain_db,
                    sample_rate,
                )?,
            ));
        }

        crate::sampler::sfizz::create_with_mode(
            plan,
            self.content_root.as_deref(),
            sample_rate,
            self.sampler_mode,
        )
    }

    fn kit(&self, plan: &InstrumentPlan, sample_rate: f32) -> Result<Box<dyn Instrument>, String> {
        let params: crate::drums::kit::KitParams = serde_json::from_value(plan.params.clone())
            .map_err(|error| format!("invalid kit params: {error}"))?;

        params.validate()?;

        let sampler = InstrumentPlan {
            kind: crate::sampler::SFIZZ.into(),
            gain_db: plan.gain_db + params.samples.gain_db,
            params: serde_json::to_value(crate::sampler::SfizzParams {
                path: params.samples.path.clone(),
                layers: Vec::new(),
            })
            .map_err(|error| error.to_string())?,
        };
        let samples = self.sfizz(&sampler, sample_rate)?;

        Ok(Box::new(crate::drums::kit::KitInstrument::new(
            &params,
            samples,
            plan.gain_db,
            sample_rate,
        )))
    }
}

pub struct DefaultEffectFactory;

impl EffectFactory for DefaultEffectFactory {
    fn create(&self, plan: &InsertPlan, sample_rate: f32) -> Result<Box<dyn Effect>, String> {
        if plan.kind == crate::plugin::CLAP_FX {
            crate::plugin::ClapPluginParams::parse(&plan.params)?;

            return Ok(Box::new(crate::plugin::UnavailableEffect::default()));
        }

        crate::fx::StarterEffectFactory.create(plan, sample_rate)
    }
}

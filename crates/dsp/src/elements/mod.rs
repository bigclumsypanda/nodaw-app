mod params;

#[cfg(feature = "native-fx")]
mod native;

pub use params::{ElementsParams, MAX_ELEMENTS_VOICES};

use crate::traits::Instrument;

pub const ELEMENTS: &str = "elements";

pub fn elements_plan(params: ElementsParams, gain_db: f32) -> crate::plan::InstrumentPlan {
    crate::plan::InstrumentPlan {
        kind: ELEMENTS.into(),
        gain_db,
        params: serde_json::to_value(params).expect("elements params"),
    }
}

pub struct ElementsFactory;

impl crate::traits::InstrumentFactory for ElementsFactory {
    fn create(
        &self,
        plan: &crate::plan::InstrumentPlan,
        _sample_rate: f32,
    ) -> Result<Box<dyn Instrument>, String> {
        let params: ElementsParams = serde_json::from_value(plan.params.clone())
            .map_err(|error| format!("elements params: {error}"))?;

        params.validate()?;

        create(params, plan.gain_db)
    }
}

#[cfg(feature = "native-fx")]
fn create(params: ElementsParams, gain_db: f32) -> Result<Box<dyn Instrument>, String> {
    Ok(Box::new(native::ElementsInstrument::new(params, gain_db)?))
}

#[cfg(all(not(feature = "native-fx"), feature = "plaits"))]
fn create(params: ElementsParams, gain_db: f32) -> Result<Box<dyn Instrument>, String> {
    Ok(Box::new(stand_in::StandIn::new(params, gain_db)))
}

#[cfg(all(not(feature = "native-fx"), not(feature = "plaits")))]
fn create(_params: ElementsParams, _gain_db: f32) -> Result<Box<dyn Instrument>, String> {
    Err("the modal voice needs the native or Plaits instruments".into())
}

#[cfg(all(not(feature = "native-fx"), feature = "plaits"))]
mod stand_in {
    use super::{ElementsParams, ELEMENTS};
    use crate::plaits::{PlaitsInstrument, PlaitsParams};
    use crate::traits::{Instrument, SplitEvent, SplitEventKind};

    const MODAL_ENGINE: u8 = 20;

    pub struct StandIn(PlaitsInstrument);

    impl StandIn {
        pub fn new(params: ElementsParams, gain_db: f32) -> Self {
            let plaits = PlaitsParams {
                engine: MODAL_ENGINE,
                harmonics: params.geometry,
                timbre: params.brightness,
                morph: params.damping,
                decay: params.damping,
                lpg_colour: params.brightness,
                level: params.level,
                voices: params.voices,
                transpose_semitones: params.transpose_semitones,
                fine_cents: params.fine_cents,
                velocity_amp: params.velocity_amp,
                ..PlaitsParams::default()
            };

            Self(PlaitsInstrument::new(plaits, gain_db))
        }
    }

    impl Instrument for StandIn {
        fn render(&mut self, events: &[SplitEvent], out: &mut [f32], sample_rate: f32) {
            self.0.render(events, out, sample_rate);
        }

        fn handle_event(&mut self, event: SplitEventKind) {
            self.0.handle_event(event);
        }

        fn reset(&mut self) {
            self.0.reset();
        }

        fn is_active(&self) -> bool {
            self.0.is_active()
        }

        fn substitutes_for(&self) -> Option<&'static str> {
            Some(ELEMENTS)
        }
    }
}

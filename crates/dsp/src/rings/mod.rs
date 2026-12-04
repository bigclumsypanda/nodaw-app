mod params;

#[cfg(feature = "native-fx")]
mod native;

pub use params::{RingsExciter, RingsModel, RingsParams, MAX_RINGS_VOICES};

use crate::traits::Instrument;

pub const RINGS: &str = "rings";

pub fn rings_plan(params: RingsParams, gain_db: f32) -> crate::plan::InstrumentPlan {
    crate::plan::InstrumentPlan {
        kind: RINGS.into(),
        gain_db,
        params: serde_json::to_value(params).expect("rings params"),
    }
}

pub struct RingsFactory;

impl crate::traits::InstrumentFactory for RingsFactory {
    fn create(
        &self,
        plan: &crate::plan::InstrumentPlan,
        _sample_rate: f32,
    ) -> Result<Box<dyn Instrument>, String> {
        let params: RingsParams = serde_json::from_value(plan.params.clone())
            .map_err(|error| format!("rings params: {error}"))?;

        params.validate()?;

        create(params, plan.gain_db)
    }
}

#[cfg(feature = "native-fx")]
fn create(params: RingsParams, gain_db: f32) -> Result<Box<dyn Instrument>, String> {
    Ok(Box::new(native::RingsInstrument::new(params, gain_db)?))
}

#[cfg(all(not(feature = "native-fx"), feature = "plaits"))]
fn create(params: RingsParams, gain_db: f32) -> Result<Box<dyn Instrument>, String> {
    Ok(Box::new(stand_in::StandIn::new(params, gain_db)))
}

#[cfg(all(not(feature = "native-fx"), not(feature = "plaits")))]
fn create(_params: RingsParams, _gain_db: f32) -> Result<Box<dyn Instrument>, String> {
    Err("the resonator needs the native or Plaits instruments".into())
}

#[cfg(all(not(feature = "native-fx"), feature = "plaits"))]
mod stand_in {
    use super::{RingsModel, RingsParams, RINGS};
    use crate::plaits::{PlaitsInstrument, PlaitsParams};
    use crate::traits::{Instrument, SplitEvent, SplitEventKind};

    const STRING_ENGINE: u8 = 19;
    const MODAL_ENGINE: u8 = 20;

    pub struct StandIn(PlaitsInstrument);

    impl StandIn {
        pub fn new(params: RingsParams, gain_db: f32) -> Self {
            let engine = match params.model {
                RingsModel::Modal | RingsModel::Fm => MODAL_ENGINE,
                RingsModel::Sympathetic | RingsModel::String => STRING_ENGINE,
            };
            let plaits = PlaitsParams {
                engine,
                harmonics: params.structure,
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
            Some(RINGS)
        }
    }
}

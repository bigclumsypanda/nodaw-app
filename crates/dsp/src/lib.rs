pub mod amp;
pub mod analysis;
pub mod clip;
pub mod diagnostics;
pub mod drums;
pub mod dsp;
#[cfg(feature = "plaits")]
pub mod dx;
pub mod effects;
pub mod elements;
pub mod engine;
pub mod export;
pub mod factories;
pub mod faust;
#[rustfmt::skip]
#[allow(
    clippy::all,
    clippy::pedantic,
    dead_code,
    non_camel_case_types,
    non_snake_case,
    non_upper_case_globals,
    unused_mut,
    unused_parens,
    unused_variables
)]
pub mod faust_gen;
pub mod fx;
pub mod instruments;
pub mod offline;
pub mod offline_cancel;
pub mod offline_progress;
pub mod patch;
#[cfg(feature = "plaits")]
pub mod plaits;
pub mod plan;
pub mod plugin;
pub mod rings;
pub mod safety;
pub mod sampler;
pub mod soundfont;
pub mod stem;
pub mod synth;
pub mod tail;
pub mod testing;
pub mod traits;
pub mod vinyl;
#[cfg(feature = "native-fx")]
pub mod warp;
pub mod wavetable;
pub mod zzfx;

pub use diagnostics::{Diagnostic, DiagnosticKind, Diagnostics};
pub use engine::{bounded, Engine, EngineError, OutputMode, PreparedPlan, Reclaimed};
pub use offline::{OfflineRenderOptions, OfflineRenderer, SampleFormat};
pub use plan::{RenderPlan, INTERNAL_SAMPLE_RATE, PLAN_VERSION};
pub use safety::{SAFETY_CEILING, SAFETY_CEILING_DB};
pub use traits::{
    Effect, EffectFactory, EngineFactories, Instrument, InstrumentFactory, SplitEvent,
    SplitEventKind,
};

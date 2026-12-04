//! Port of the DSP code from the Mutable Instruments Plaits module (vendored for NoDAW).
#![no_std]

extern crate alloc;

// NoDAW: thread-local random state on native targets (see ../NODAW.txt).
#[cfg(not(target_arch = "wasm32"))]
extern crate std;

pub mod chords;
pub mod downsampler;
pub mod drums;
pub mod engine;
pub mod engine2;
pub mod envelope;
pub mod fm;
pub mod fx;
pub mod noise;
pub mod oscillator;
pub mod physical_modelling;
pub mod resources;
pub mod speech;
pub mod utils;
pub mod voice;

/// Sample rate used by the original code.
///
/// Used as reference for calculations that are dependent on it.
pub const REF_SAMPLE_RATE: f32 = 48000.0;

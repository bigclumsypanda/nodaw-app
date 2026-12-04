use std::sync::Arc;

use crate::plan::{Articulation, InsertPlan, InstrumentPlan};

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SplitEvent {
    pub frame: usize,
    pub kind: SplitEventKind,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum SplitEventKind {
    NoteOn {
        id: u64,
        pitch: u8,
        velocity: u8,
        articulation: Articulation,
        glide: bool,
    },
    NoteOff {
        id: u64,
        pitch: u8,
    },
    Control {
        controller: u8,
        value: u8,
    },
    PitchBend {
        semitones: f32,
    },
    Midi {
        status: u8,
        data1: u8,
        data2: u8,
    },
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum ParamId {
    CutoffHz = 0,
}

pub const PARAM_COUNT: usize = 1;

impl ParamId {
    pub const ALL: [ParamId; PARAM_COUNT] = [ParamId::CutoffHz];

    #[inline(always)]
    pub fn index(self) -> usize {
        self as usize
    }
}

// `out` is frames * 2 interleaved stereo; implementations keep all state so any block split renders the same stream.
pub trait Instrument: Send {
    fn render(&mut self, events: &[SplitEvent], out: &mut [f32], sample_rate: f32);

    fn handle_event(&mut self, event: SplitEventKind) {
        let _ = event;
    }

    fn set_param_curve(&mut self, param: ParamId, curve: &[f32]) {
        let _ = (param, curve);
    }

    fn reset(&mut self);

    fn seek(&mut self, frame: u64) {
        let _ = frame;
        self.reset();
    }

    fn set_held(&mut self, held: bool) {
        let _ = held;
    }

    fn set_tempo(&mut self, bpm: f64) {
        let _ = bpm;
    }

    fn set_tempo_map(&mut self, map: &crate::plan::TempoMap) {
        self.set_tempo(map.bpm);
    }

    fn latency_frames(&self) -> u32 {
        0
    }

    fn is_active(&self) -> bool {
        false
    }

    fn substitutes_for(&self) -> Option<&'static str> {
        None
    }

    fn failure(&self) -> Option<&str> {
        None
    }

    fn needs_rebuild(&self) -> bool {
        false
    }
}

pub trait Effect: Send {
    fn render(&mut self, input: &[f32], output: &mut [f32], frames: usize, sample_rate: f32);

    fn reset(&mut self);

    fn seek(&mut self, frame: u64) {
        let _ = frame;
        self.reset();
    }

    fn enter(&mut self, _frame: u64) {}

    fn wrap(&mut self, _frame: u64) {}

    fn adopt(&mut self, _next: &mut dyn Effect) -> bool {
        false
    }

    fn take_state(&mut self, _playing: &mut dyn Effect) -> bool {
        false
    }

    fn as_any_mut(&mut self) -> Option<&mut dyn std::any::Any> {
        None
    }

    fn set_tempo(&mut self, bpm: f64) {
        let _ = bpm;
    }

    fn set_tempo_map(&mut self, map: &crate::plan::TempoMap) {
        self.set_tempo(map.bpm);
    }

    fn automate(&mut self, param: crate::plan::AutomationParam, value: f32) {
        let _ = (param, value);
    }

    fn automation_reset(&mut self) {}

    fn automates_by_events(&self) -> bool {
        false
    }

    fn automate_at(&mut self, param: crate::plan::AutomationParam, value: f32, frame: usize) {
        let _ = (param, value, frame);
    }

    fn take_gain_reduction_db(&mut self) -> f32 {
        0.0
    }

    fn failure(&self) -> Option<&str> {
        None
    }

    fn needs_rebuild(&self) -> bool {
        false
    }

    fn substitutes_for(&self) -> Option<&'static str> {
        None
    }

    fn latency_frames(&self) -> u32 {
        0
    }

    fn sidechain_source(&self) -> Option<&str> {
        None
    }

    fn render_with_sidechain(
        &mut self,
        input: &[f32],
        output: &mut [f32],
        frames: usize,
        sample_rate: f32,
        sidechain: Option<&[f32]>,
    ) {
        let _ = sidechain;
        self.render(input, output, frames, sample_rate);
    }
}

pub trait InstrumentFactory: Send + Sync {
    fn create(
        &self,
        plan: &InstrumentPlan,
        sample_rate: f32,
    ) -> Result<Box<dyn Instrument>, String>;

    fn creates_side_by_side(&self, kind: &str) -> bool {
        kind != crate::plugin::CLAP
    }

    fn sample(&self, path: &str) -> Result<Arc<crate::sampler::wav::SampleData>, String> {
        crate::sampler::library::PackFileLibrary::sample(path)
            .ok_or_else(|| format!("`{path}` is not loaded"))
    }
}

pub trait EffectFactory: Send + Sync {
    fn create(&self, plan: &InsertPlan, sample_rate: f32) -> Result<Box<dyn Effect>, String>;
}

#[derive(Clone)]
pub struct EngineFactories {
    pub instruments: Arc<dyn InstrumentFactory>,
    pub effects: Arc<dyn EffectFactory>,
}

impl Default for EngineFactories {
    fn default() -> Self {
        Self {
            instruments: Arc::new(crate::factories::DefaultInstrumentFactory::default()),
            effects: Arc::new(crate::factories::DefaultEffectFactory),
        }
    }
}

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::plan::InstrumentPlan;
use crate::traits::{Instrument, ParamId, SplitEvent, SplitEventKind};

use super::{DrumInstrument, DrumParams};

pub const KIT: &str = "kit";

const SCRATCH_FRAMES: usize = 1024;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct KitSamples {
    pub path: String,
    pub notes: Vec<u8>,
    pub gain_db: f32,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct KitParams {
    pub synth: DrumParams,
    pub samples: KitSamples,
}

impl KitParams {
    pub fn validate(&self) -> Result<(), String> {
        self.synth.validate()?;

        if self.samples.notes.is_empty()
            || self.samples.notes.len() > 128
            || self.samples.notes.iter().any(|note| *note > 127)
        {
            return Err("kit samples must play 1..128 MIDI notes".into());
        }

        if !self.samples.gain_db.is_finite() || !(-60.0..=24.0).contains(&self.samples.gain_db) {
            return Err("kit samples gainDb must be within -60..24".into());
        }

        Ok(())
    }
}

pub fn kit_plan(params: KitParams, gain_db: f32) -> InstrumentPlan {
    InstrumentPlan {
        kind: KIT.into(),
        gain_db,
        params: serde_json::to_value(params).expect("kit params serialize"),
    }
}

pub struct KitInstrument {
    synth: DrumInstrument,
    samples: Box<dyn Instrument>,
    sampled: [bool; 128],
    scratch: Vec<f32>,
}

impl KitInstrument {
    pub fn new(
        params: &KitParams,
        samples: Box<dyn Instrument>,
        gain_db: f32,
        sample_rate: f32,
    ) -> Self {
        let mut sampled = [false; 128];

        for note in &params.samples.notes {
            sampled[usize::from(*note)] = true;
        }

        Self {
            synth: DrumInstrument::new(params.synth, gain_db, sample_rate),
            samples,
            sampled,
            scratch: vec![0.0; SCRATCH_FRAMES * 2],
        }
    }

    fn route(&mut self, event: SplitEventKind) {
        match event {
            SplitEventKind::NoteOn { pitch, .. } | SplitEventKind::NoteOff { pitch, .. } => {
                if self.sampled[usize::from(pitch.min(127))] {
                    self.samples.handle_event(event);
                } else {
                    self.synth.handle_event(event);
                }
            }
            _ => {
                self.samples.handle_event(event);
                self.synth.handle_event(event);
            }
        }
    }

    fn render_span(&mut self, out: &mut [f32], sample_rate: f32) {
        for chunk in out.chunks_mut(SCRATCH_FRAMES * 2) {
            let scratch = &mut self.scratch[..chunk.len()];

            self.synth.render(&[], chunk, sample_rate);
            self.samples.render(&[], scratch, sample_rate);

            for (sample, recorded) in chunk.iter_mut().zip(scratch.iter()) {
                *sample += *recorded;
            }
        }
    }
}

impl Instrument for KitInstrument {
    fn render(&mut self, events: &[SplitEvent], out: &mut [f32], sample_rate: f32) {
        let frames = out.len() / 2;
        let mut start = 0usize;

        for event in events {
            let at = event.frame.min(frames);

            if at > start {
                self.render_span(&mut out[start * 2..at * 2], sample_rate);
                start = at;
            }

            self.route(event.kind);
        }

        if start < frames {
            self.render_span(&mut out[start * 2..frames * 2], sample_rate);
        }
    }

    fn handle_event(&mut self, event: SplitEventKind) {
        self.route(event);
    }

    fn set_param_curve(&mut self, param: ParamId, curve: &[f32]) {
        self.samples.set_param_curve(param, curve);
    }

    fn reset(&mut self) {
        self.synth.reset();
        self.samples.reset();
    }

    fn latency_frames(&self) -> u32 {
        self.samples.latency_frames()
    }

    fn is_active(&self) -> bool {
        self.synth.is_active() || self.samples.is_active()
    }

    fn substitutes_for(&self) -> Option<&'static str> {
        self.samples.substitutes_for()
    }
}

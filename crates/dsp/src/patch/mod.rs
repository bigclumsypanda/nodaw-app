mod effects;
mod macros;
pub mod params;
mod runtime;
mod sample_source;
pub mod text;

use std::path::PathBuf;
use std::sync::Arc;

use crate::dsp::glide::glide_seconds;
use crate::dsp::{gain_from_db, Smoothed};
use crate::plan::InstrumentPlan;
use crate::sampler::wav::SampleData;
use crate::traits::{Instrument, InstrumentFactory, ParamId, SplitEvent, SplitEventKind};

use params::{PatchParams, MAX_PATCH_VOICES};
use runtime::PatchVoice;

pub use params::{
    FilterMode, MacroCurve, ModTarget, PatchMacroDecl, PatchNode, PatchVaryDecl, MAX_PATCH_COST,
    MAX_PATCH_DELAY_FRAMES, MAX_PATCH_NODES, MAX_PATCH_SOURCES, PATCH,
};
pub use text::{parse_patch_text, PatchTextError};

pub fn patch_plan(params: PatchParams, gain_db: f32) -> InstrumentPlan {
    InstrumentPlan {
        kind: PATCH.into(),
        gain_db,
        params: serde_json::to_value(params).expect("patch params serialize"),
    }
}

pub struct PatchInstrument {
    voices: Vec<PatchVoice>,
    gain: f32,
    expression: Smoothed,
    bend: f32,
    sustain: bool,
    age: u64,
    glide_s: f32,
}

impl PatchInstrument {
    fn new(
        params: PatchParams,
        samples: &[Option<Arc<SampleData>>],
        gain_db: f32,
        sample_rate: f32,
    ) -> Self {
        let mut voices = Vec::with_capacity(MAX_PATCH_VOICES);

        for index in 0..MAX_PATCH_VOICES {
            voices.push(PatchVoice::new(
                &params,
                samples,
                sample_rate,
                index as u64 * 0x9e37_79b9 + 0x1234_5678,
            ));
        }

        Self {
            voices,
            gain: gain_from_db(gain_db),
            expression: Smoothed::new(1.0),
            bend: 0.0,
            sustain: false,
            age: 0,
            glide_s: params.glide_s,
        }
    }

    fn apply(&mut self, kind: SplitEventKind) {
        match kind {
            SplitEventKind::NoteOn {
                id,
                pitch,
                velocity,
                articulation,
                glide,
            } => self.note_on(
                pitch,
                id,
                velocity,
                glide || articulation.is_legato(),
                glide,
            ),
            SplitEventKind::NoteOff { id, pitch } => self.note_off(id, pitch),
            SplitEventKind::Control { controller, value } => self.set_controller(controller, value),
            SplitEventKind::PitchBend { semitones } => self.set_bend(semitones),
            SplitEventKind::Midi { .. } => {}
        }
    }

    fn note_on(&mut self, note: u8, id: u64, velocity: u8, slur: bool, glide: bool) {
        let age = self.age;
        self.age = self.age.wrapping_add(1);
        let glide = glide.then(|| glide_seconds(self.glide_s));

        if slur {
            let held = self
                .voices
                .iter()
                .enumerate()
                .filter(|(_, voice)| voice.is_held())
                .max_by_key(|(_, voice)| voice.age())
                .map(|(index, _)| index);

            if let Some(index) = held {
                self.voices[index].trigger(note, id, velocity, self.bend, age, glide, false);

                return;
            }
        }

        let selected = self
            .voices
            .iter()
            .position(|voice| !voice.is_active())
            .unwrap_or_else(|| {
                let mut oldest = 0usize;
                let mut oldest_age = u64::MAX;

                for (index, voice) in self.voices.iter().enumerate() {
                    if voice.age() < oldest_age {
                        oldest_age = voice.age();
                        oldest = index;
                    }
                }

                oldest
            });

        self.voices[selected].trigger(note, id, velocity, self.bend, age, None, true);
    }

    fn note_off(&mut self, id: u64, note: u8) {
        let mut released = false;

        for index in (0..self.voices.len()).rev() {
            let voice = &mut self.voices[index];

            if voice.is_active() && id != 0 && voice.note_id() == id && !released {
                voice.note_off();
                released = true;
            }
        }

        if !released && id == 0 {
            for index in (0..self.voices.len()).rev() {
                let voice = &mut self.voices[index];

                if voice.is_active() && voice.note() == note && !released {
                    voice.note_off();
                    released = true;
                }
            }
        }

        if !self.sustain {
            for voice in &mut self.voices {
                voice.release_sustained();
            }
        }
    }

    fn set_controller(&mut self, controller: u8, value: u8) {
        match controller {
            11 => self.expression.set_target(
                crate::dsp::performance::expression_gain(value),
                crate::engine::PARAM_RAMP_FRAMES,
            ),
            64 => {
                self.sustain = value >= 64;

                if !self.sustain {
                    for voice in &mut self.voices {
                        voice.release_sustained();
                    }
                }
            }
            _ => {}
        }
    }

    fn set_bend(&mut self, semitones: f32) {
        self.bend = semitones;

        for voice in &mut self.voices {
            if voice.is_active() {
                voice.set_bend(semitones);
            }
        }
    }
}

impl Instrument for PatchInstrument {
    fn render(&mut self, events: &[SplitEvent], out: &mut [f32], _sample_rate: f32) {
        let frames = out.len() / 2;
        let mut cursor = 0usize;

        for index in 0..frames {
            while cursor < events.len() && events[cursor].frame <= index {
                self.apply(events[cursor].kind);
                cursor += 1;
            }

            let expression = self.expression.tick();
            let mut left = 0.0f32;
            let mut right = 0.0f32;

            for voice in &mut self.voices {
                if voice.is_active() {
                    let (voice_left, voice_right) = voice.next();

                    left += voice_left;
                    right += voice_right;
                }
            }

            out[index * 2] = left * expression * self.gain;
            out[index * 2 + 1] = right * expression * self.gain;
        }
    }

    fn set_param_curve(&mut self, _param: ParamId, _curve: &[f32]) {}

    fn handle_event(&mut self, event: SplitEventKind) {
        self.apply(event);
    }

    fn reset(&mut self) {
        for voice in &mut self.voices {
            voice.silence();
        }

        self.expression.snap(1.0);
        self.bend = 0.0;
        self.sustain = false;
        self.age = 0;
    }

    fn is_active(&self) -> bool {
        self.voices.iter().any(PatchVoice::is_active)
    }
}

pub struct PatchFactory {
    content_root: Option<PathBuf>,
}

impl PatchFactory {
    pub fn new(content_root: Option<PathBuf>) -> Self {
        Self { content_root }
    }

    fn samples(&self, params: &PatchParams) -> Result<Vec<Option<Arc<SampleData>>>, String> {
        params
            .nodes
            .iter()
            .map(|node| match node {
                PatchNode::Sample { path, .. } => self.sample(path).map(Some),
                _ => Ok(None),
            })
            .collect()
    }

    fn sample(&self, path: &str) -> Result<Arc<SampleData>, String> {
        if let Some(data) = crate::sampler::library::PackFileLibrary::sample(path) {
            return Ok(data);
        }

        let Some(root) = &self.content_root else {
            return Err(format!(
                "sample `{path}` is not loaded and there is no content root to read it from"
            ));
        };
        let file = crate::sampler::pack_files::verified_pack_file(root, path, MAX_SAMPLE_BYTES)?;

        crate::sampler::cache::SampleCache::load(&file, 48_000)
    }
}

const MAX_SAMPLE_BYTES: u64 = 48_000 * 60 * 6 + 1024;

impl InstrumentFactory for PatchFactory {
    fn create(
        &self,
        plan: &InstrumentPlan,
        sample_rate: f32,
    ) -> Result<Box<dyn Instrument>, String> {
        if plan.kind != PATCH {
            return Err(format!("unknown instrument kind `{}`", plan.kind));
        }

        let params: PatchParams = serde_json::from_value(plan.params.clone())
            .map_err(|error| format!("invalid patch params: {error}"))?;

        params.validate()?;

        let samples = self.samples(&params)?;

        Ok(Box::new(PatchInstrument::new(
            params,
            &samples,
            plan.gain_db,
            sample_rate,
        )))
    }
}

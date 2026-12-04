mod hand;
pub mod kit;
mod metal;
pub mod models;
pub mod params;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::dsp::gain_from_db;
use crate::plan::InstrumentPlan;
use crate::traits::{Instrument, InstrumentFactory, ParamId, SplitEvent, SplitEventKind};

use hand::{ClapModel, PercModel};
use metal::{MetalKind, MetalModel};
use mi_plaits_dsp::utils::random;
use models::{DrumModel, KickModel, SnareModel, TomModel};
pub use params::{
    ClapParams, DrumCircuit, DrumParams, HatParams, KickParams, PercParams, SnareParams, TomParams,
    DRUM,
};

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub enum DrumPad {
    Kick,
    Snare,
    Clap,
    HatClosed,
    HatOpen,
    Cymbal,
    Tom,
    Perc,
}

fn pad_pool(pad: DrumPad) -> usize {
    match pad {
        DrumPad::HatClosed | DrumPad::HatOpen => 4,
        _ => 2,
    }
}

// Seeding order: new pads go last, so existing pads keep their noise seeds (and their sound).
const PADS: [DrumPad; 8] = [
    DrumPad::Kick,
    DrumPad::Snare,
    DrumPad::Clap,
    DrumPad::HatClosed,
    DrumPad::HatOpen,
    DrumPad::Tom,
    DrumPad::Perc,
    DrumPad::Cymbal,
];

pub fn pad_for_note(note: u8) -> DrumPad {
    match note {
        35 | 36 => DrumPad::Kick,
        38 | 40 => DrumPad::Snare,
        39 => DrumPad::Clap,
        42 | 44 => DrumPad::HatClosed,
        46 => DrumPad::HatOpen,
        49 | 51 | 52 | 53 | 55 | 57 | 59 => DrumPad::Cymbal,
        41 | 43 | 45 | 47 | 48 | 50 => DrumPad::Tom,
        _ => DrumPad::Perc,
    }
}

pub fn drum_plan(params: DrumParams, gain_db: f32) -> InstrumentPlan {
    InstrumentPlan {
        kind: DRUM.into(),
        gain_db,
        params: serde_json::to_value(params).expect("drum params serialize"),
    }
}

struct PadVoice {
    pad: DrumPad,
    model: Box<dyn DrumModel>,
    age: u64,
    active: bool,
    quiet: usize,
    fade: f32,
    choked: bool,
}

// Hits start on this grid (a third of a millisecond), so output does not depend on the host's block cuts.
const BLOCK: usize = 16;
const QUIET_LEVEL: f32 = 1.0e-5;
const QUIET_FRAMES: usize = 12_000;
const CHOKE_S: f32 = 0.006;
// Plaits' random state is loaded before and saved after each render, so output depends only on this plan.
const RNG_SEED: u32 = 0x5d1f_0a37;

pub struct DrumInstrument {
    params: DrumParams,
    voices: Vec<PadVoice>,
    gain: f32,
    age: u64,
    sample_rate: f32,
    carry: [f32; BLOCK * 2],
    carry_pos: usize,
    mono: [f32; BLOCK],
    rng: u32,
}

impl DrumInstrument {
    pub(crate) fn new(params: DrumParams, gain_db: f32, sample_rate: f32) -> Self {
        let mut voices = Vec::new();
        let mut seed = 0x1234_5678u64;

        for pad in PADS {
            for _ in 0..pad_pool(pad) {
                seed = seed.wrapping_add(0x9e37_79b9);
                voices.push(PadVoice {
                    pad,
                    model: build_model(pad, seed, sample_rate),
                    age: 0,
                    active: false,
                    quiet: 0,
                    fade: 1.0,
                    choked: false,
                });
            }
        }

        Self {
            params,
            voices,
            gain: gain_from_db(gain_db),
            age: 1,
            sample_rate,
            carry: [0.0; BLOCK * 2],
            carry_pos: BLOCK,
            mono: [0.0; BLOCK],
            rng: RNG_SEED,
        }
    }

    fn note_on(&mut self, note: u8, velocity: u8) {
        let pad = pad_for_note(note);

        if pad == DrumPad::HatClosed {
            for voice in &mut self.voices {
                if voice.pad == DrumPad::HatOpen && voice.active {
                    voice.choked = true;
                }
            }
        }

        let selected = self
            .voices
            .iter()
            .enumerate()
            .filter(|(_, voice)| voice.pad == pad)
            .find(|(_, voice)| !voice.active)
            .or_else(|| {
                self.voices
                    .iter()
                    .enumerate()
                    .filter(|(_, voice)| voice.pad == pad)
                    .min_by_key(|(_, voice)| voice.age)
            })
            .map(|(index, _)| index);

        if let Some(index) = selected {
            let voice = &mut self.voices[index];

            voice.age = self.age;
            voice.active = true;
            voice.quiet = 0;
            voice.fade = 1.0;
            voice.choked = false;
            voice
                .model
                .trigger(&self.params, velocity as f32 / 127.0, note);
            self.age = self.age.wrapping_add(1);
        }
    }

    fn render_block(&mut self) {
        let choke_step = 1.0 / (CHOKE_S * self.sample_rate);

        self.carry = [0.0; BLOCK * 2];
        random::seed(self.rng);

        for voice in &mut self.voices {
            if !voice.active {
                continue;
            }

            voice.model.render(&self.params, &mut self.mono);

            let (level, pan) = voice.model.placement(&self.params);
            let (left, right) = pan_gains(pan);
            let mut peak = 0.0f32;

            for (frame, sample) in self.mono.iter().enumerate() {
                let value = sample * level * voice.fade;

                peak = peak.max(value.abs());
                self.carry[frame * 2] += value * left;
                self.carry[frame * 2 + 1] += value * right;

                if voice.choked {
                    voice.fade = (voice.fade - choke_step).max(0.0);
                }
            }

            voice.quiet = if peak < QUIET_LEVEL {
                voice.quiet + BLOCK
            } else {
                0
            };

            if voice.quiet >= QUIET_FRAMES || (voice.choked && voice.fade <= 0.0) {
                voice.active = false;
            }
        }

        self.rng = random::state();
        self.carry_pos = 0;
    }
}

fn pan_gains(pan: f32) -> (f32, f32) {
    let angle = (pan.clamp(-1.0, 1.0) + 1.0) * core::f32::consts::FRAC_PI_4;

    (libm::cosf(angle), libm::sinf(angle))
}

fn build_model(pad: DrumPad, seed: u64, sample_rate: f32) -> Box<dyn DrumModel> {
    match pad {
        DrumPad::Kick => Box::new(KickModel::new(sample_rate)),
        DrumPad::Snare => Box::new(SnareModel::new(sample_rate)),
        DrumPad::Clap => Box::new(ClapModel::new(sample_rate, seed)),
        DrumPad::HatClosed => Box::new(MetalModel::new(sample_rate, MetalKind::Closed)),
        DrumPad::HatOpen => Box::new(MetalModel::new(sample_rate, MetalKind::Open)),
        DrumPad::Cymbal => Box::new(MetalModel::new(sample_rate, MetalKind::Cymbal)),
        DrumPad::Tom => Box::new(TomModel::new(sample_rate)),
        DrumPad::Perc => Box::new(PercModel::new(sample_rate, seed)),
    }
}

impl Instrument for DrumInstrument {
    fn render(&mut self, events: &[SplitEvent], out: &mut [f32], _sample_rate: f32) {
        let frames = out.len() / 2;
        let mut cursor = 0usize;

        for index in 0..frames {
            while cursor < events.len() && events[cursor].frame <= index {
                if let SplitEventKind::NoteOn {
                    pitch, velocity, ..
                } = events[cursor].kind
                {
                    self.note_on(pitch, velocity);
                }

                cursor += 1;
            }

            if self.carry_pos == BLOCK {
                self.render_block();
            }

            out[index * 2] = self.carry[self.carry_pos * 2] * self.gain;
            out[index * 2 + 1] = self.carry[self.carry_pos * 2 + 1] * self.gain;
            self.carry_pos += 1;
        }
    }

    fn set_param_curve(&mut self, _param: ParamId, _curve: &[f32]) {}

    fn handle_event(&mut self, event: SplitEventKind) {
        if let SplitEventKind::NoteOn {
            pitch, velocity, ..
        } = event
        {
            self.note_on(pitch, velocity);
        }
    }

    fn reset(&mut self) {
        for voice in &mut self.voices {
            voice.model.reset();
            voice.age = 0;
            voice.active = false;
            voice.quiet = 0;
            voice.fade = 1.0;
            voice.choked = false;
        }

        self.age = 1;
        self.carry = [0.0; BLOCK * 2];
        self.carry_pos = BLOCK;
        self.rng = RNG_SEED;
    }

    fn is_active(&self) -> bool {
        self.carry_pos < BLOCK || self.voices.iter().any(|voice| voice.active)
    }
}

pub struct DrumFactory;

impl InstrumentFactory for DrumFactory {
    fn create(
        &self,
        plan: &InstrumentPlan,
        sample_rate: f32,
    ) -> Result<Box<dyn Instrument>, String> {
        if plan.kind != DRUM {
            return Err(format!("unknown instrument kind `{}`", plan.kind));
        }

        let params: DrumParams = serde_json::from_value(plan.params.clone())
            .map_err(|error| format!("invalid drum params: {error}"))?;

        params.validate()?;

        Ok(Box::new(DrumInstrument::new(
            params,
            plan.gain_db,
            sample_rate,
        )))
    }
}

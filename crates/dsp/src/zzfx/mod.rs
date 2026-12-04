//! ZzFX-compatible SFX generator: a Rust port of Frank Force's
//! ZzFX v1.3 (MIT, <https://github.com/KilledByAPixel/ZzFX>) for the engine's
//! one-shot voice. The canonical 20-number `zzfx(...)` array is the wire
//! format ([`ZzfxParams`]), so sounds import and export unchanged.
//!
//! The instrument is a one-shot generator: a `NoteOn` triggers one fixed-length
//! sound and `NoteOff` is ignored. Up to four voices overlap; the oldest is
//! stolen. Each voice runs the reference per-sample loop ([`synth`]) and never
//! allocates while rendering. The per-trigger frequency-randomness draw comes
//! from an FNV-1a seed over the 20 parameters, so a render is reproducible.
//!
//! ZzFX MIT License
//!
//! Copyright (c) 2019 - Frank Force
//!
//! Permission is hereby granted, free of charge, to any person obtaining a copy
//! of this software and associated documentation files (the "Software"), to deal
//! in the Software without restriction, including without limitation the rights
//! to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
//! copies of the Software, and to permit persons to whom the Software is
//! furnished to do so, subject to the following conditions:
//!
//! The above copyright notice and this permission notice shall be included in
//! all copies or substantial portions of the Software.
//!
//! THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
//! IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
//! FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
//! AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
//! LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
//! FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS
//! IN THE SOFTWARE.

mod params;
mod synth;

use crate::dsp::gain_from_db;
use crate::plan::InstrumentPlan;
use crate::traits::{Instrument, InstrumentFactory, SplitEvent, SplitEventKind};

#[cfg(test)]
pub(crate) use params::ranges as zzfx_ranges;
pub use params::{ZzfxParams, DEFAULT_ZZFX, ZZFX};
pub(crate) use params::{ZZFX_FIELDS, ZZFX_FIELD_ALIASES};
pub(crate) use synth::ZzfxSynth;

const MAX_ZZFX_VOICES: usize = 4;

pub fn zzfx_plan(params: ZzfxParams, gain_db: f32) -> InstrumentPlan {
    InstrumentPlan {
        kind: ZZFX.into(),
        gain_db,
        params: serde_json::to_value(params).expect("zzfx params serialize"),
    }
}

struct ZzfxVoice {
    synth: ZzfxSynth,
    age: u64,
}

pub struct ZzfxInstrument {
    gain: f32,
    voices: Vec<ZzfxVoice>,
    seed: u64,
    rng: u64,
    age: u64,
}

impl ZzfxInstrument {
    fn new(params: ZzfxParams, gain_db: f32, sample_rate: f32) -> Self {
        let seed = seed_from_params(&params);
        let mut voices = Vec::with_capacity(MAX_ZZFX_VOICES);

        for _ in 0..MAX_ZZFX_VOICES {
            voices.push(ZzfxVoice {
                synth: ZzfxSynth::new(&params, sample_rate),
                age: 0,
            });
        }

        Self {
            gain: gain_from_db(gain_db),
            voices,
            seed,
            rng: seed,
            age: 1,
        }
    }

    fn note_on(&mut self) {
        let selected = self
            .voices
            .iter()
            .position(|voice| !voice.synth.is_active())
            .unwrap_or_else(|| {
                self.voices
                    .iter()
                    .enumerate()
                    .min_by_key(|(_, voice)| voice.age)
                    .map(|(index, _)| index)
                    .unwrap_or(0)
            });

        let random = self.next_random();
        let age = self.age;

        self.age = self.age.wrapping_add(1);
        self.voices[selected].age = age;
        self.voices[selected].synth.trigger(random);
    }

    fn next_random(&mut self) -> f32 {
        splitmix_unit(&mut self.rng)
    }
}

pub(crate) fn splitmix_unit(state: &mut u64) -> f32 {
    *state = state.wrapping_add(0x9e37_79b9_7f4a_7c15);
    let mut z = *state;

    z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
    z ^= z >> 31;

    ((z >> 40) as f32) * (1.0 / 16_777_216.0)
}

impl Instrument for ZzfxInstrument {
    fn render(&mut self, events: &[SplitEvent], out: &mut [f32], _sample_rate: f32) {
        let frames = out.len() / 2;
        let mut cursor = 0usize;

        for index in 0..frames {
            while cursor < events.len() && events[cursor].frame <= index {
                if let SplitEventKind::NoteOn { .. } = events[cursor].kind {
                    self.note_on();
                }

                cursor += 1;
            }

            let mut sample = 0.0f32;

            for voice in &mut self.voices {
                if voice.synth.is_active() {
                    sample += voice.synth.next();
                }
            }

            let value = sample * self.gain;

            out[index * 2] = value;
            out[index * 2 + 1] = value;
        }
    }

    fn handle_event(&mut self, event: SplitEventKind) {
        if let SplitEventKind::NoteOn { .. } = event {
            self.note_on();
        }
    }

    fn reset(&mut self) {
        for voice in &mut self.voices {
            voice.synth.silence();
            voice.age = 0;
        }

        self.rng = self.seed;
        self.age = 1;
    }

    fn is_active(&self) -> bool {
        self.voices.iter().any(|voice| voice.synth.is_active())
    }
}

fn seed_from_params(params: &ZzfxParams) -> u64 {
    let mut hash = 0xcbf2_9ce4_8422_2325u64;

    for value in params.to_array() {
        for byte in value.to_bits().to_le_bytes() {
            hash ^= byte as u64;
            hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
        }
    }

    hash
}

pub struct ZzfxFactory;

impl InstrumentFactory for ZzfxFactory {
    fn create(
        &self,
        plan: &InstrumentPlan,
        sample_rate: f32,
    ) -> Result<Box<dyn Instrument>, String> {
        if plan.kind != ZZFX {
            return Err(format!("unknown instrument kind `{}`", plan.kind));
        }

        let params: ZzfxParams = serde_json::from_value(plan.params.clone())
            .map_err(|error| format!("invalid zzfx params: {error}"))?;

        params.validate()?;

        Ok(Box::new(ZzfxInstrument::new(
            params,
            plan.gain_db,
            sample_rate,
        )))
    }
}

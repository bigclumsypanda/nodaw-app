use serde::{Deserialize, Serialize};
use ts_rs::TS;

use mi_plaits_dsp::utils::random;
use mi_plaits_dsp::voice::{Modulations, Patch, Voice};

use crate::dsp::glide::{glide_seconds, PitchGlide};
use crate::dsp::{gain_from_db, PerformanceControls};
use crate::instruments::{midi_to_frequency, NoteStart};
use crate::plan::INTERNAL_SAMPLE_RATE;
use crate::traits::{Instrument, SplitEvent, SplitEventKind};

pub const PLAITS: &str = "plaits";

const PLAITS_BLOCK: usize = 24;
pub const MAX_PLAITS_VOICES: u8 = 8;
pub const PLAITS_ENGINE_COUNT: u8 = 24;
const SILENT_BLOCKS: u32 = 32;
const SELF_ENVELOPED_ENGINES: [u8; 8] = [2, 3, 4, 19, 20, 21, 22, 23];

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct PlaitsParams {
    pub engine: u8,
    pub harmonics: f32,
    pub timbre: f32,
    pub morph: f32,
    pub decay: f32,
    pub lpg_colour: f32,
    pub level: f32,
    pub voices: u8,
    pub transpose_semitones: i8,
    pub fine_cents: f32,
    pub velocity_amp: f32,
    pub pitch_cents: f32,
    #[serde(default)]
    pub glide_s: f32,
}

impl Default for PlaitsParams {
    fn default() -> Self {
        Self {
            engine: 0,
            harmonics: 0.5,
            timbre: 0.5,
            morph: 0.5,
            decay: 0.5,
            lpg_colour: 0.5,
            level: 0.85,
            voices: 4,
            transpose_semitones: 0,
            fine_cents: 0.0,
            velocity_amp: 0.6,
            pitch_cents: 0.0,
            glide_s: 0.0,
        }
    }
}

// Measured pitch offsets of upstream engines: six-op (2..=4) sound an octave low, the string machine (21) sharp.
fn engine_pitch_offset_cents(engine: u8) -> f32 {
    match engine {
        2..=4 => 1_200.0,
        21 => -83.0,
        _ => 0.0,
    }
}

impl PlaitsParams {
    pub fn validate(&self) -> Result<(), String> {
        if !self.glide_s.is_finite() || !(0.0..=2.0).contains(&self.glide_s) {
            return Err("glideS must be within 0..2".into());
        }

        if self.engine >= PLAITS_ENGINE_COUNT {
            return Err(format!("engine must be within 0..{PLAITS_ENGINE_COUNT}"));
        }

        for (name, value) in [
            ("harmonics", self.harmonics),
            ("timbre", self.timbre),
            ("morph", self.morph),
            ("decay", self.decay),
            ("lpgColour", self.lpg_colour),
            ("velocityAmp", self.velocity_amp),
        ] {
            if !value.is_finite() || !(0.0..=1.0).contains(&value) {
                return Err(format!("{name} must be within 0..1"));
            }
        }

        if !self.level.is_finite() || !(0.0..=1.5).contains(&self.level) {
            return Err("level must be within 0..1.5".into());
        }

        if !(1..=MAX_PLAITS_VOICES).contains(&self.voices) {
            return Err(format!("voices must be within 1..{MAX_PLAITS_VOICES}"));
        }

        if !(-24..=24).contains(&self.transpose_semitones) {
            return Err("transposeSemitones must be within -24..24".into());
        }

        if !self.fine_cents.is_finite() || !(-100.0..=100.0).contains(&self.fine_cents) {
            return Err("fineCents must be within -100..100".into());
        }

        if !self.pitch_cents.is_finite() || !(-200.0..=200.0).contains(&self.pitch_cents) {
            return Err("pitchCents must be within -200..200".into());
        }

        Ok(())
    }
}

struct PlaitsVoice {
    voice: Voice<'static>,
    pitch: PitchGlide,
    note_id: u64,
    velocity: f32,
    gate: bool,
    sustain_hold: bool,
    silent_blocks: u32,
    active: bool,
    started: u64,
}

impl PlaitsVoice {
    fn new() -> Self {
        Self {
            voice: Voice::new(PLAITS_BLOCK, 48_000.0),
            pitch: PitchGlide::new(60.0),
            note_id: 0,
            velocity: 0.8,
            gate: false,
            sustain_hold: false,
            silent_blocks: 0,
            active: false,
            started: 0,
        }
    }
}

// The crate's random state is process-wide: each instrument loads its own stream before a run and saves it after.
const RNG_SEED: u32 = 0x2f6e_2b1d;

fn rng_seed_for(params: &PlaitsParams) -> u32 {
    RNG_SEED ^ (u32::from(params.engine) << 8) ^ u32::from(params.voices)
}

pub struct PlaitsInstrument {
    params: PlaitsParams,
    voices: Vec<PlaitsVoice>,
    bend_semitones: f32,
    performance: PerformanceControls,
    vibrato: f32,
    sustain: bool,
    age: u64,
    carry: Vec<f32>,
    carry_pos: usize,
    gain: f32,
    rng: u32,
}

impl PlaitsInstrument {
    pub fn new(params: PlaitsParams, gain_db: f32) -> Self {
        let seed = rng_seed_for(&params);

        random::seed(seed);

        let voices = (0..params.voices).map(|_| PlaitsVoice::new()).collect();
        let rng = random::state();

        Self {
            rng,
            params,
            voices,
            bend_semitones: 0.0,
            performance: PerformanceControls::new(),
            vibrato: 0.0,
            sustain: false,
            age: 0,
            carry: vec![0.0; PLAITS_BLOCK],
            carry_pos: PLAITS_BLOCK,
            gain: gain_from_db(gain_db),
        }
    }

    fn patch_for(params: &PlaitsParams, bend: f32, voice: &PlaitsVoice) -> Patch {
        let correction = (engine_pitch_offset_cents(params.engine) + params.pitch_cents) / 100.0;

        Patch {
            note: voice.pitch.value() + bend + correction,
            harmonics: params.harmonics,
            timbre: params.timbre,
            morph: params.morph,
            frequency_modulation_amount: 0.0,
            timbre_modulation_amount: 0.0,
            morph_modulation_amount: 0.0,
            engine: params.engine as usize,
            decay: params.decay,
            lpg_colour: params.lpg_colour,
        }
    }

    // LEVEL always takes the gate, or voices drone after note-off; TRIG only for self-shaping engines (it makes chiptune arpeggiate).
    fn modulations(engine: u8, gate: bool) -> Modulations {
        let level = if gate { 1.0 } else { 0.0 };

        Modulations {
            engine: 0.0,
            note: 0.0,
            frequency: 0.0,
            harmonics: 0.0,
            timbre: 0.0,
            morph: 0.0,
            trigger: level,
            level,
            frequency_patched: false,
            timbre_patched: false,
            morph_patched: false,
            trigger_patched: SELF_ENVELOPED_ENGINES.contains(&engine),
            level_patched: true,
        }
    }

    fn render_block(&mut self) {
        for sample in &mut self.carry {
            *sample = 0.0;
        }

        let mut mono = [0.0f32; PLAITS_BLOCK];
        let mut aux = [0.0f32; PLAITS_BLOCK];
        let params = self.params;
        let bend = self.bend_semitones + self.vibrato;

        for voice in &mut self.voices {
            if !voice.active {
                continue;
            }

            voice.pitch.tick();

            let patch = PlaitsInstrument::patch_for(&params, bend, voice);
            let modulations = PlaitsInstrument::modulations(params.engine, voice.gate);
            let velocity = voice.velocity;

            voice
                .voice
                .render(&patch, &modulations, &mut mono, &mut aux);

            let mut peak = 0.0f32;

            for (index, sample) in mono.iter().enumerate() {
                let value = sample * velocity;

                peak = peak.max(value.abs());
                self.carry[index] += value;
            }

            if !voice.gate && peak < 1.0e-4 {
                voice.silent_blocks += 1;

                if voice.silent_blocks >= SILENT_BLOCKS || voice.sustain_hold {
                    voice.active = false;
                    voice.voice.init();
                }
            } else {
                voice.silent_blocks = 0;
            }
        }

        self.carry_pos = 0;
    }

    fn note_on(&mut self, start: NoteStart) {
        self.age += 1;

        let note = start.pitch as f32
            + self.params.transpose_semitones as f32
            + self.params.fine_cents / 100.0;

        if start.slur {
            let held = self
                .voices
                .iter()
                .enumerate()
                .filter(|(_, voice)| voice.active && voice.gate && !voice.sustain_hold)
                .max_by_key(|(_, voice)| voice.started)
                .map(|(index, _)| index);

            if let Some(index) = held {
                let glide = start.glide.then(|| glide_seconds(self.params.glide_s));
                let voice = &mut self.voices[index];

                voice.pitch.go(
                    note,
                    glide,
                    INTERNAL_SAMPLE_RATE as f32 / PLAITS_BLOCK as f32,
                );
                voice.note_id = start.id;
                voice.started = self.age;

                return;
            }
        }

        let index = self
            .voices
            .iter()
            .position(|voice| !voice.active)
            .or_else(|| {
                self.voices
                    .iter()
                    .enumerate()
                    .filter(|(_, voice)| !voice.gate)
                    .min_by_key(|(_, voice)| voice.started)
                    .or_else(|| {
                        self.voices
                            .iter()
                            .enumerate()
                            .min_by_key(|(_, voice)| voice.started)
                    })
                    .map(|(index, _)| index)
            })
            .unwrap_or(0);
        let age = self.age;
        let voice = &mut self.voices[index];

        voice.pitch.jump(note);
        voice.note_id = start.id;
        let normalized = start.velocity as f32 / 127.0;

        voice.velocity = (1.0 - self.params.velocity_amp + self.params.velocity_amp * normalized)
            .clamp(0.0, 1.0);
        voice.started = age;
        voice.gate = true;
        voice.sustain_hold = false;
        voice.silent_blocks = 0;
        voice.active = true;
        voice.voice.init();
    }

    fn note_off(&mut self, id: u64, pitch: u8) {
        let transpose = self.params.transpose_semitones as f32 + self.params.fine_cents / 100.0;

        for voice in &mut self.voices {
            let matches = if id == 0 {
                (voice.pitch.target() - (pitch as f32 + transpose)).abs() < 0.5
            } else {
                voice.note_id == id
            };

            if !voice.active || !voice.gate || !matches {
                continue;
            }

            if self.sustain {
                voice.sustain_hold = true;
            } else {
                voice.gate = false;
            }
        }
    }
}

impl Instrument for PlaitsInstrument {
    fn render(&mut self, events: &[SplitEvent], out: &mut [f32], sample_rate: f32) {
        random::seed(self.rng);
        self.render_inner(events, out, sample_rate);
        self.rng = random::state();
    }

    fn handle_event(&mut self, event: SplitEventKind) {
        random::seed(self.rng);
        self.handle_event_inner(event);
        self.rng = random::state();
    }

    fn reset(&mut self) {
        random::seed(rng_seed_for(&self.params));
        self.reset_inner();
        self.rng = random::state();
    }

    fn is_active(&self) -> bool {
        self.voices.iter().any(|voice| voice.active)
    }
}

impl PlaitsInstrument {
    fn render_inner(&mut self, events: &[SplitEvent], out: &mut [f32], _sample_rate: f32) {
        let frames = out.len() / 2;
        let mut cursor = 0usize;
        let mut event_index = 0usize;

        while cursor < frames {
            while let Some(event) = events.get(event_index) {
                if event.frame > cursor {
                    break;
                }

                self.handle_event_inner(event.kind);
                event_index += 1;
            }

            let next_event = events
                .get(event_index)
                .map(|event| event.frame)
                .unwrap_or(usize::MAX);
            let chunk = (next_event - cursor).min(frames - cursor);

            for offset in 0..chunk {
                let (expression, vibrato) = self.performance.tick(INTERNAL_SAMPLE_RATE as f32);

                self.vibrato = vibrato;

                if self.carry_pos >= PLAITS_BLOCK {
                    self.render_block();
                }

                let sample =
                    self.carry[self.carry_pos] * self.params.level * expression * self.gain;
                let frame = (cursor + offset) * 2;

                out[frame] = sample;
                out[frame + 1] = sample;
                self.carry_pos += 1;
            }

            cursor += chunk;

            if chunk == 0 {
                break;
            }
        }

        while let Some(event) = events.get(event_index) {
            self.handle_event_inner(event.kind);
            event_index += 1;
        }
    }

    fn handle_event_inner(&mut self, event: SplitEventKind) {
        match event {
            SplitEventKind::NoteOn {
                id,
                pitch,
                velocity,
                articulation,
                glide,
            } => self.note_on(NoteStart::new(id, pitch, velocity, articulation, glide)),
            SplitEventKind::NoteOff { id, pitch } => self.note_off(id, pitch),
            SplitEventKind::Control { controller, value } => {
                if controller == 64 {
                    self.set_sustain(value);
                } else {
                    self.performance.control(controller, value);
                }
            }
            SplitEventKind::PitchBend { semitones } => self.bend_semitones = semitones,
            SplitEventKind::Midi { .. } => {}
        }
    }

    fn set_sustain(&mut self, value: u8) {
        self.sustain = value >= 64;

        if self.sustain {
            return;
        }

        for voice in &mut self.voices {
            if voice.sustain_hold {
                voice.sustain_hold = false;
                voice.gate = false;
            }
        }
    }

    fn reset_inner(&mut self) {
        for voice in &mut self.voices {
            voice.active = false;
            voice.gate = false;
            voice.sustain_hold = false;
            voice.voice.init();
        }

        self.sustain = false;
        self.performance.reset();
        self.vibrato = 0.0;
        self.carry_pos = PLAITS_BLOCK;
        self.age = 0;
    }
}

pub fn plaits_plan(params: PlaitsParams, gain_db: f32) -> crate::plan::InstrumentPlan {
    crate::plan::InstrumentPlan {
        kind: PLAITS.into(),
        gain_db,
        params: serde_json::to_value(params).expect("plaits params"),
    }
}

pub fn plaits_frequency(note: u8) -> f32 {
    midi_to_frequency(note, 0.0)
}

pub struct PlaitsFactory;

impl crate::traits::InstrumentFactory for PlaitsFactory {
    fn create(
        &self,
        plan: &crate::plan::InstrumentPlan,
        _sample_rate: f32,
    ) -> Result<Box<dyn Instrument>, String> {
        let params: PlaitsParams = serde_json::from_value(plan.params.clone())
            .map_err(|error| format!("plaits params: {error}"))?;

        params.validate()?;

        Ok(Box::new(PlaitsInstrument::new(params, plan.gain_db)))
    }
}

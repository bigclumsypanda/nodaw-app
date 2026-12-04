mod params;

use std::cell::RefCell;
use std::sync::OnceLock;

use mi_plaits_dsp::fm::algorithms::Algorithms;
use mi_plaits_dsp::fm::dx_units::pitch_mod_sensitivity;
use mi_plaits_dsp::fm::lfo::Lfo;
use mi_plaits_dsp::fm::voice::{Voice, VoiceParameters};
use mi_plaits_dsp::utils::random;

pub use params::{
    DxEnvelopeParams, DxLfoParams, DxOperatorParams, DxParams, DxTopology, DX_ALGORITHMS,
    DX_OPERATORS, MAX_DX_VOICES,
};

use crate::dsp::glide::{glide_seconds, PitchGlide};
use crate::dsp::performance::CC_MODULATION;
use crate::dsp::{gain_from_db, PerformanceControls};
use crate::instruments::NoteStart;
use crate::plan::INTERNAL_SAMPLE_RATE;
use crate::traits::{Instrument, SplitEvent, SplitEventKind};

pub const DX: &str = "dx";

const DX_BLOCK: usize = 24;
const SILENT_BLOCKS: u32 = 32;
const VOICE_GAIN: f32 = 0.5;
const WHEEL_PITCH_DEPTH: f32 = 0.5;
const MOTION_BRIGHTNESS: f32 = 0.5;
const RNG_SEED: u32 = 0x6d58_1f3b;

type Core = Voice<'static, DX_OPERATORS, 32>;

fn algorithms() -> &'static Algorithms<DX_OPERATORS, 32> {
    static ALGORITHMS: OnceLock<Algorithms<DX_OPERATORS, 32>> = OnceLock::new();

    ALGORITHMS.get_or_init(|| {
        let mut algorithms = Algorithms::new();

        algorithms.init();
        algorithms
    })
}

pub struct CoreTopology;

impl CoreTopology {
    fn indices(algorithm: u8, operator: usize) -> (u32, u32) {
        (
            u32::from(algorithm.saturating_sub(1)),
            (DX_OPERATORS - 1 - operator) as u32,
        )
    }
}

impl DxTopology for CoreTopology {
    fn is_carrier(&self, algorithm: u8, operator: usize) -> bool {
        let (algorithm, operator) = Self::indices(algorithm, operator);

        !algorithms().is_modulator(algorithm, operator)
    }

    fn is_feedback_source(&self, algorithm: u8, operator: usize) -> bool {
        let (algorithm, operator) = Self::indices(algorithm, operator);

        algorithms().is_feedback_source(algorithm, operator)
    }
}

struct DxVoice {
    core: Core,
    lfo: Lfo,
    pitch: PitchGlide,
    note_id: u64,
    velocity: f32,
    gate: bool,
    rendered_gate: bool,
    // The core strikes only on a rising gate: a stolen voice still gated sees one closed block first.
    restrike: bool,
    sustain_hold: bool,
    silent_blocks: u32,
    active: bool,
    started: u64,
    scratch: [[f32; DX_BLOCK]; 4],
}

impl DxVoice {
    fn new(params: &DxParams) -> Self {
        let mut core = Core::new();
        let mut lfo = Lfo::new();
        let patch = params.patch(&CoreTopology);

        core.init(algorithms(), INTERNAL_SAMPLE_RATE as f32);
        lfo.init(INTERNAL_SAMPLE_RATE as f32);
        lfo.set(&patch.modulations);
        core.set_patch(Some(patch));
        // Precompute the envelopes: the core skips the first block after a patch change, losing the attack.
        core.setup();

        Self {
            core,
            lfo,
            pitch: PitchGlide::new(60.0),
            note_id: 0,
            velocity: 0.8,
            gate: false,
            rendered_gate: false,
            restrike: false,
            sustain_hold: false,
            silent_blocks: 0,
            active: false,
            started: 0,
            scratch: [[0.0; DX_BLOCK]; 4],
        }
    }
}

pub struct DxInstrument {
    params: DxParams,
    voices: Vec<DxVoice>,
    bend_semitones: f32,
    performance: PerformanceControls,
    wheel: f32,
    sustain: bool,
    age: u64,
    carry: [f32; DX_BLOCK],
    carry_pos: usize,
    gain: f32,
    rng: u32,
}

impl DxInstrument {
    pub fn new(params: DxParams, gain_db: f32) -> Self {
        let voices = if params.mono { 1 } else { params.voices };
        let voices = (0..voices).map(|_| DxVoice::new(&params)).collect();

        Self {
            params,
            voices,
            bend_semitones: 0.0,
            performance: PerformanceControls::new(),
            wheel: 0.0,
            sustain: false,
            age: 0,
            carry: [0.0; DX_BLOCK],
            carry_pos: DX_BLOCK,
            gain: gain_from_db(gain_db),
            rng: RNG_SEED,
        }
    }

    fn note_for(&self, pitch: u8) -> f32 {
        f32::from(pitch)
            + f32::from(self.params.transpose)
            + (self.params.fine_cents + self.params.pitch_cents) / 100.0
    }

    fn render_block(&mut self) {
        self.carry = [0.0; DX_BLOCK];

        let bend = self.bend_semitones;
        let standing = self.params.motion;
        let wheel = self.wheel;
        let brightness = self.params.brightness;
        let sensitivity = pitch_mod_sensitivity(self.params.lfo.pitch_sensitivity);

        for voice in &mut self.voices {
            if !voice.active {
                continue;
            }

            let note = voice.pitch.tick() + bend;
            let gate = voice.gate && !voice.restrike;

            voice.lfo.step(DX_BLOCK as f32);

            let swing = voice.lfo.value() - 0.5;
            let extra = swing * (standing + wheel) * WHEEL_PITCH_DEPTH * sensitivity;
            let parameters = VoiceParameters {
                sustain: false,
                gate,
                note,
                velocity: voice.velocity,
                brightness: (brightness + swing * standing * MOTION_BRIGHTNESS).clamp(0.0, 1.0),
                envelope_control: 0.5,
                pitch_mod: voice.lfo.pitch_mod() + extra,
                amp_mod: voice.lfo.amp_mod(),
            };

            for buffer in &mut voice.scratch {
                *buffer = [0.0; DX_BLOCK];
            }

            let [out, first, second, third] = &mut voice.scratch;
            let buffers = [
                RefCell::new(&mut out[..]),
                RefCell::new(&mut first[..]),
                RefCell::new(&mut second[..]),
                RefCell::new(&mut third[..]),
            ];

            voice.core.render_scaled(&parameters, &buffers, 1.0, 1.0);
            voice.rendered_gate = gate;
            voice.restrike = false;

            let mut peak = 0.0f32;

            for (mixed, sample) in self.carry.iter_mut().zip(voice.scratch[0].iter()) {
                let value = sample * VOICE_GAIN;

                peak = peak.max(value.abs());
                *mixed += value;
            }

            if !voice.gate && peak < 1.0e-4 {
                voice.silent_blocks += 1;

                if voice.silent_blocks >= SILENT_BLOCKS {
                    voice.active = false;
                }
            } else {
                voice.silent_blocks = 0;
            }
        }

        self.carry_pos = 0;
    }

    fn note_on(&mut self, start: NoteStart) {
        self.age += 1;

        let note = self.note_for(start.pitch);
        let slur = start.slur || self.params.mono;

        if slur {
            if let Some(index) = self.held_voice() {
                let glide = (start.glide || self.params.mono && self.params.glide_s > 0.0)
                    .then(|| glide_seconds(self.params.glide_s));
                let age = self.age;
                let voice = &mut self.voices[index];

                voice
                    .pitch
                    .go(note, glide, INTERNAL_SAMPLE_RATE as f32 / DX_BLOCK as f32);
                voice.note_id = start.id;
                voice.started = age;

                return;
            }
        }

        let index = self.free_voice();
        let age = self.age;
        let voice = &mut self.voices[index];

        voice.restrike = voice.active && voice.rendered_gate;
        voice.pitch.jump(note);
        voice.note_id = start.id;
        voice.velocity = f32::from(start.velocity) / 127.0;
        voice.started = age;
        voice.gate = true;
        voice.sustain_hold = false;
        voice.silent_blocks = 0;
        voice.active = true;
        voice.lfo.reset();
    }

    fn held_voice(&self) -> Option<usize> {
        self.voices
            .iter()
            .enumerate()
            .filter(|(_, voice)| voice.active && voice.gate && !voice.sustain_hold)
            .max_by_key(|(_, voice)| voice.started)
            .map(|(index, _)| index)
    }

    fn free_voice(&self) -> usize {
        if let Some(index) = self.voices.iter().position(|voice| !voice.active) {
            return index;
        }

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
            .unwrap_or(0)
    }

    fn note_off(&mut self, id: u64, pitch: u8) {
        let note = self.note_for(pitch);

        for voice in &mut self.voices {
            let matches = if id == 0 {
                (voice.pitch.target() - note).abs() < 0.5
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

    fn handle(&mut self, event: SplitEventKind) {
        match event {
            SplitEventKind::NoteOn {
                id,
                pitch,
                velocity,
                articulation,
                glide,
            } => self.note_on(NoteStart::new(id, pitch, velocity, articulation, glide)),
            SplitEventKind::NoteOff { id, pitch } => self.note_off(id, pitch),
            SplitEventKind::Control {
                controller: 64,
                value,
            } => self.set_sustain(value),
            SplitEventKind::Control {
                controller: CC_MODULATION,
                value,
            } => self.wheel = f32::from(value.min(127)) / 127.0,
            SplitEventKind::Control { controller, value } => {
                self.performance.control(controller, value);
            }
            SplitEventKind::PitchBend { semitones } => self.bend_semitones = semitones,
            SplitEventKind::Midi { .. } => {}
        }
    }

    fn render_events(&mut self, events: &[SplitEvent], out: &mut [f32]) {
        let frames = out.len() / 2;
        let mut cursor = 0usize;
        let mut event_index = 0usize;

        while cursor < frames {
            while let Some(event) = events.get(event_index) {
                if event.frame > cursor {
                    break;
                }

                self.handle(event.kind);
                event_index += 1;
            }

            let next_event = events
                .get(event_index)
                .map(|event| event.frame)
                .unwrap_or(usize::MAX);
            let chunk = (next_event - cursor).min(frames - cursor);

            for offset in 0..chunk {
                let (expression, _) = self.performance.tick(INTERNAL_SAMPLE_RATE as f32);

                if self.carry_pos >= DX_BLOCK {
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
            self.handle(event.kind);
            event_index += 1;
        }
    }
}

impl Instrument for DxInstrument {
    fn render(&mut self, events: &[SplitEvent], out: &mut [f32], _sample_rate: f32) {
        random::seed(self.rng);
        self.render_events(events, out);
        self.rng = random::state();
    }

    fn handle_event(&mut self, event: SplitEventKind) {
        self.handle(event);
    }

    fn reset(&mut self) {
        for voice in &mut self.voices {
            *voice = DxVoice::new(&self.params);
        }

        self.bend_semitones = 0.0;
        self.performance.reset();
        self.wheel = 0.0;
        self.sustain = false;
        self.age = 0;
        self.carry_pos = DX_BLOCK;
        self.rng = RNG_SEED;
    }

    fn is_active(&self) -> bool {
        self.voices.iter().any(|voice| voice.active)
    }
}

pub fn dx_plan(params: DxParams, gain_db: f32) -> crate::plan::InstrumentPlan {
    crate::plan::InstrumentPlan {
        kind: DX.into(),
        gain_db,
        params: serde_json::to_value(params).expect("dx params"),
    }
}

pub struct DxFactory;

impl crate::traits::InstrumentFactory for DxFactory {
    fn create(
        &self,
        plan: &crate::plan::InstrumentPlan,
        _sample_rate: f32,
    ) -> Result<Box<dyn Instrument>, String> {
        let params: DxParams = serde_json::from_value(plan.params.clone())
            .map_err(|error| format!("dx params: {error}"))?;

        params.validate()?;

        Ok(Box::new(DxInstrument::new(params, plan.gain_db)))
    }
}

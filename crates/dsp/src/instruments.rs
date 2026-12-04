use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::dsp::{gain_from_db, Adsr, Oscillator, Svf, Waveform};
use crate::plan::InstrumentPlan;
use crate::traits::{Instrument, InstrumentFactory, ParamId, SplitEvent, SplitEventKind};

pub const TEST_SINE: &str = "testSine";
pub const TEST_NOISE: &str = "testNoise";
pub const TEST_SAMPLER: &str = "testSampler";

const MAX_VOICES: usize = 32;
const SAMPLER_TABLE_LEN: usize = 256;
const VOICE_CEILING: f32 = 4.0;
const VIBRATO_HZ: f64 = 5.0;
const VIBRATO_MAX_SEMITONES: f32 = 0.5;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct EnvelopeParams {
    pub attack_s: f32,
    pub decay_s: f32,
    pub sustain: f32,
    pub release_s: f32,
}

impl Default for EnvelopeParams {
    fn default() -> Self {
        Self {
            attack_s: 0.01,
            decay_s: 0.1,
            sustain: 0.7,
            release_s: 0.2,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct FilterParams {
    pub kind: FilterKind,
    pub cutoff_hz: f32,
    pub resonance: f32,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub enum FilterKind {
    None,
    Lowpass,
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct TestVoiceParams {
    envelope: EnvelopeParams,
    filter: FilterParams,
}

impl Default for TestVoiceParams {
    fn default() -> Self {
        Self {
            envelope: EnvelopeParams {
                attack_s: 0.01,
                decay_s: 0.1,
                sustain: 0.7,
                release_s: 0.2,
            },
            filter: FilterParams {
                kind: FilterKind::Lowpass,
                cutoff_hz: 8_000.0,
                resonance: 0.7,
            },
        }
    }
}

pub fn test_instrument_plan(
    kind: &str,
    gain_db: f32,
    envelope: EnvelopeParams,
    filter: FilterParams,
) -> InstrumentPlan {
    let params = TestVoiceParams { envelope, filter };

    InstrumentPlan {
        kind: kind.into(),
        gain_db,
        params: serde_json::to_value(params).expect("test voice params serialize"),
    }
}

enum VoiceSource {
    Oscillator(Oscillator),
    Noise(XorShift32),
    Sampler { phase: f64, increment: f64 },
}

struct Voice {
    source: VoiceSource,
    wave: Waveform,
    envelope: Adsr,
    filter: Svf,
    filter_enabled: bool,
    gain: f32,
    pitch: f32,
    bend_semitones: f32,
    note: u8,
    note_id: u64,
    age: u64,
    pending_release: bool,
    base_cutoff: f32,
}

impl Voice {
    fn new(kind: &str, params: &TestVoiceParams, sample_rate: f32) -> Self {
        let wave = match kind {
            TEST_NOISE => Waveform::Saw,
            _ => Waveform::Sine,
        };
        let source = match kind {
            TEST_NOISE => VoiceSource::Noise(XorShift32::new(1)),
            TEST_SAMPLER => VoiceSource::Sampler {
                phase: 0.0,
                increment: 0.0,
            },
            _ => VoiceSource::Oscillator(Oscillator::new(sample_rate, 440.0)),
        };
        let mut envelope = Adsr::new(sample_rate);

        envelope.set_times(
            params.envelope.attack_s,
            params.envelope.decay_s,
            params.envelope.sustain,
            params.envelope.release_s,
        );

        Self {
            source,
            wave,
            envelope,
            filter: Svf::new(params.filter.cutoff_hz, params.filter.resonance),
            filter_enabled: params.filter.kind == FilterKind::Lowpass,
            gain: gain_from_db(0.0),
            pitch: 440.0,
            bend_semitones: 0.0,
            note: 0,
            note_id: 0,
            age: 0,
            pending_release: false,
            base_cutoff: params.filter.cutoff_hz,
        }
    }

    fn note_on(
        &mut self,
        note: u8,
        id: u64,
        velocity: u8,
        bend_semitones: f32,
        seed: u64,
        age: u64,
    ) {
        self.note = note;
        self.note_id = id;
        self.age = age;
        self.bend_semitones = bend_semitones;
        self.pending_release = false;
        self.envelope.kill();
        self.envelope.note_on(velocity as f32 / 127.0);
        self.pitch = midi_to_frequency(note, bend_semitones);

        match &mut self.source {
            VoiceSource::Oscillator(oscillator) => oscillator.reset(),
            VoiceSource::Noise(noise) => {
                *noise = XorShift32::new(seed ^ ((note as u64) << 32) ^ age);
            }
            VoiceSource::Sampler { phase, increment } => {
                *phase = 0.0;
                *increment = 0.0;
            }
        }
    }

    fn note_off(&mut self) {
        if self.envelope.is_active() {
            self.pending_release = true;
        }
    }

    fn release_sustained(&mut self) {
        if self.pending_release {
            self.pending_release = false;
            self.envelope.note_off();
        }
    }

    fn kill(&mut self) {
        self.envelope.kill();
        self.pending_release = false;
    }

    fn silence(&mut self) {
        self.kill();
        self.filter.reset();
        self.filter.set_cutoff(self.base_cutoff);
    }

    fn is_active(&self) -> bool {
        self.envelope.is_active()
    }

    fn set_bend(&mut self, semitones: f32) {
        self.bend_semitones = semitones;
        self.pitch = midi_to_frequency(self.note, semitones);
    }

    fn set_cutoff(&mut self, cutoff_hz: f32) {
        self.filter.set_cutoff(cutoff_hz);
    }

    #[inline(always)]
    fn next(&mut self, sample_rate: f32, sampler_table: &[f32], vibrato_semitones: f32) -> f32 {
        if !self.envelope.is_active() {
            return 0.0;
        }

        let pitch = self.pitch * libm::exp2f(vibrato_semitones / 12.0);
        let raw = match &mut self.source {
            VoiceSource::Oscillator(oscillator) => {
                oscillator.set_frequency(sample_rate, pitch);
                oscillator.next(self.wave)
            }
            VoiceSource::Noise(noise) => noise.next_f32(),
            VoiceSource::Sampler { phase, increment } => {
                *increment = (pitch as f64 / sample_rate as f64) * SAMPLER_TABLE_LEN as f64;
                let index = *phase as usize % SAMPLER_TABLE_LEN;
                let next = (index + 1) % SAMPLER_TABLE_LEN;
                let fraction = (*phase - index as f64) as f32;
                let sample =
                    sampler_table[index] * (1.0 - fraction) + sampler_table[next] * fraction;
                *phase += *increment;

                if *phase >= SAMPLER_TABLE_LEN as f64 {
                    *phase -= SAMPLER_TABLE_LEN as f64;
                }

                sample
            }
        };
        let envelope = self.envelope.tick();
        let filtered = if self.filter_enabled {
            self.filter.next(sample_rate, raw)
        } else {
            raw
        };

        crate::dsp::flush_denormal(
            (filtered * envelope * self.gain).clamp(-VOICE_CEILING, VOICE_CEILING),
        )
    }
}

pub struct TestInstrument {
    voices: Vec<Voice>,
    sampler_table: Vec<f32>,
    base_cutoff: f32,
    cutoff: f32,
    cutoff_curve: Vec<f32>,
    expression: crate::dsp::Smoothed,
    bend_semitones: f32,
    sustain: bool,
    vibrato_depth: f32,
    vibrato_phase: f64,
    note_seed: u64,
    age_counter: u64,
}

impl TestInstrument {
    fn new(kind: &str, plan: &InstrumentPlan, sample_rate: f32) -> Result<Self, String> {
        let params: TestVoiceParams = serde_json::from_value(plan.params.clone())
            .map_err(|error| format!("invalid test-voice params: {error}"))?;

        if !(20.0..=20_000.0).contains(&params.filter.cutoff_hz) {
            return Err("filter cutoff must be within 20..20000".into());
        }

        if !(0.05..=10.0).contains(&params.filter.resonance) {
            return Err("filter resonance must be within 0.05..10".into());
        }

        for (field, value) in [
            ("attackS", params.envelope.attack_s),
            ("decayS", params.envelope.decay_s),
            ("releaseS", params.envelope.release_s),
        ] {
            if !value.is_finite() || value < 0.0 {
                return Err(format!("envelope {field} must be >= 0"));
            }
        }

        if !(0.0..=1.0).contains(&params.envelope.sustain) {
            return Err("envelope sustain must be within 0..1".into());
        }

        let mut voices = Vec::with_capacity(MAX_VOICES);

        for _ in 0..MAX_VOICES {
            let mut voice = Voice::new(kind, &params, sample_rate);
            voice.gain = gain_from_db(plan.gain_db);
            voices.push(voice);
        }

        let sampler_table = if kind == TEST_SAMPLER {
            generate_sampler_table()
        } else {
            Vec::new()
        };
        let note_seed = fnv1a(kind.as_bytes()) as u64;

        Ok(Self {
            voices,
            sampler_table,
            base_cutoff: params.filter.cutoff_hz,
            cutoff: params.filter.cutoff_hz,
            cutoff_curve: Vec::with_capacity(256),
            expression: crate::dsp::Smoothed::new(1.0),
            bend_semitones: 0.0,
            sustain: false,
            vibrato_depth: 0.0,
            vibrato_phase: 0.0,
            note_seed,
            age_counter: 0,
        })
    }

    fn apply(&mut self, kind: SplitEventKind) {
        match kind {
            SplitEventKind::NoteOn {
                id,
                pitch,
                velocity,
                ..
            } => self.note_on(pitch, id, velocity),
            SplitEventKind::NoteOff { id, pitch } => self.note_off(id, pitch),
            SplitEventKind::Control { controller, value } => self.set_controller(controller, value),
            SplitEventKind::PitchBend { semitones } => self.set_bend(semitones),
            SplitEventKind::Midi { .. } => {}
        }
    }

    fn note_on(&mut self, note: u8, id: u64, velocity: u8) {
        let mut selected: Option<usize> = None;

        for (index, voice) in self.voices.iter().enumerate() {
            if !voice.is_active() {
                selected = Some(index);
                break;
            }
        }

        let index = selected.unwrap_or_else(|| {
            let mut oldest = 0usize;
            let mut age = u64::MAX;

            for (index, voice) in self.voices.iter().enumerate() {
                if voice.age < age {
                    age = voice.age;
                    oldest = index;
                }
            }

            oldest
        });
        let seed = self.note_seed ^ ((note as u64) << 16);
        let age = self.age_counter;
        self.age_counter = self.age_counter.wrapping_add(1);
        let bend = self.bend_semitones;

        if let Some(voice) = self.voices.get_mut(index) {
            voice.kill();
            voice.note_on(note, id, velocity, bend, seed, age);
        }
    }

    fn note_off(&mut self, id: u64, note: u8) {
        let mut released = false;

        for voice in self.voices.iter_mut().rev() {
            if voice.is_active() && id != 0 && voice.note_id == id && !released {
                voice.note_off();
                released = true;
            }
        }

        if !released {
            for voice in self.voices.iter_mut().rev() {
                if voice.is_active() && voice.note == note && !released {
                    voice.note_off();
                    released = true;
                }
            }
        }

        if !self.sustain {
            for voice in self.voices.iter_mut() {
                voice.release_sustained();
            }
        }
    }

    fn set_controller(&mut self, controller: u8, value: u8) {
        let normalized = value as f32 / 127.0;

        match controller {
            1 => self.vibrato_depth = normalized * VIBRATO_MAX_SEMITONES,
            11 => self.expression.set_target(
                crate::dsp::performance::expression_gain(value),
                crate::engine::PARAM_RAMP_FRAMES,
            ),
            64 => {
                self.sustain = value >= 64;

                if !self.sustain {
                    for voice in self.voices.iter_mut() {
                        voice.release_sustained();
                    }
                }
            }
            _ => {}
        }
    }

    fn set_bend(&mut self, semitones: f32) {
        self.bend_semitones = semitones;

        for voice in self.voices.iter_mut() {
            if voice.is_active() {
                voice.set_bend(semitones);
            }
        }
    }
}

impl Instrument for TestInstrument {
    fn render(&mut self, events: &[SplitEvent], out: &mut [f32], sample_rate: f32) {
        let frames = out.len() / 2;
        let mut cursor = 0usize;

        for index in 0..frames {
            while cursor < events.len() && events[cursor].frame <= index {
                self.apply(events[cursor].kind);
                cursor += 1;
            }

            if let Some(value) = self.cutoff_curve.get(index) {
                if value.is_finite() {
                    self.cutoff = *value;
                }
            }

            let cutoff = self.cutoff;
            let vibrato = self.vibrato_depth as f64 * libm::sin(self.vibrato_phase);
            self.vibrato_phase += core::f64::consts::TAU * VIBRATO_HZ / sample_rate as f64;

            if self.vibrato_phase >= core::f64::consts::TAU {
                self.vibrato_phase -= core::f64::consts::TAU;
            }

            let vibrato = vibrato as f32;
            let expression = self.expression.tick();
            let mut sum = 0.0f32;

            for voice in &mut self.voices {
                if voice.is_active() {
                    voice.set_cutoff(cutoff);
                    sum += voice.next(sample_rate, &self.sampler_table, vibrato);
                }
            }

            let value = sum * expression;

            out[index * 2] = value;
            out[index * 2 + 1] = value;
        }
    }

    fn set_param_curve(&mut self, param: ParamId, curve: &[f32]) {
        if param != ParamId::CutoffHz {
            return;
        }

        self.cutoff_curve.clear();

        if curve.is_empty() {
            self.cutoff = self.base_cutoff;
        } else {
            self.cutoff_curve.extend_from_slice(curve);
        }
    }

    fn handle_event(&mut self, event: SplitEventKind) {
        self.apply(event);
    }

    fn reset(&mut self) {
        for voice in self.voices.iter_mut() {
            voice.silence();
        }

        self.cutoff = self.base_cutoff;
        self.cutoff_curve.clear();
        self.expression.snap(1.0);
        self.sustain = false;
        self.vibrato_depth = 0.0;
        self.vibrato_phase = 0.0;
        self.bend_semitones = 0.0;
        self.age_counter = 0;
    }

    fn is_active(&self) -> bool {
        self.voices.iter().any(Voice::is_active)
    }
}

pub struct TestInstrumentFactory;

impl InstrumentFactory for TestInstrumentFactory {
    fn create(
        &self,
        plan: &InstrumentPlan,
        sample_rate: f32,
    ) -> Result<Box<dyn Instrument>, String> {
        match plan.kind.as_str() {
            TEST_SINE | TEST_NOISE | TEST_SAMPLER => Ok(Box::new(TestInstrument::new(
                &plan.kind,
                plan,
                sample_rate,
            )?)),
            other => Err(format!("unknown instrument kind `{other}`")),
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct NoteStart {
    pub id: u64,
    pub pitch: u8,
    pub velocity: u8,
    pub slur: bool,
    pub glide: bool,
}

impl NoteStart {
    pub(crate) fn new(
        id: u64,
        pitch: u8,
        velocity: u8,
        articulation: crate::plan::Articulation,
        glide: bool,
    ) -> Self {
        Self {
            id,
            pitch,
            velocity,
            slur: glide || articulation.is_legato(),
            glide,
        }
    }
}

pub fn note_to_frequency(note: f32) -> f32 {
    440.0 * libm::exp2f((note - 69.0) / 12.0)
}

pub fn midi_to_frequency(note: u8, bend_semitones: f32) -> f32 {
    let semitones = note as f32 - 69.0 + bend_semitones;

    440.0 * libm::exp2f(semitones / 12.0)
}

fn generate_sampler_table() -> Vec<f32> {
    let mut table = Vec::with_capacity(SAMPLER_TABLE_LEN);

    for index in 0..SAMPLER_TABLE_LEN {
        let phase = index as f32 / SAMPLER_TABLE_LEN as f32;
        let value = libm::sinf(phase * core::f32::consts::TAU) * 0.6
            + libm::sinf(phase * core::f32::consts::TAU * 2.0) * 0.25
            + libm::sinf(phase * core::f32::consts::TAU * 3.0) * 0.15;
        table.push(value);
    }

    table
}

fn fnv1a(bytes: &[u8]) -> u32 {
    let mut hash = 0x811c_9dc5u32;

    for byte in bytes {
        hash ^= *byte as u32;
        hash = hash.wrapping_mul(0x0100_0193);
    }

    hash
}

#[derive(Clone, Copy, Debug)]
struct XorShift32 {
    state: u32,
}

impl XorShift32 {
    fn new(seed: u64) -> Self {
        Self {
            state: (seed as u32) | 1,
        }
    }

    #[inline(always)]
    fn next_u32(&mut self) -> u32 {
        let mut state = self.state;
        state ^= state << 13;
        state ^= state >> 17;
        state ^= state << 5;
        self.state = state;

        state
    }

    #[inline(always)]
    fn next_f32(&mut self) -> f32 {
        (self.next_u32() as f32 / u32::MAX as f32) * 2.0 - 1.0
    }
}

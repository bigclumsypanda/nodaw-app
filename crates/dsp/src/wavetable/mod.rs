use std::sync::{Arc, OnceLock};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::dsp::envelope::Stage;
use crate::dsp::glide::{glide_seconds, PitchGlide};
use crate::dsp::{gain_from_db, Adsr, PerformanceControls};
use crate::instruments::{note_to_frequency, EnvelopeParams, NoteStart};
use crate::plan::INTERNAL_SAMPLE_RATE;
use crate::traits::{Instrument, InstrumentFactory, SplitEvent, SplitEventKind};

pub const WAVETABLE: &str = "wavetable";
pub const MAX_WAVETABLE_VOICES: u8 = 8;
pub const TABLE_LEN: usize = 1_024;
const MAX_HARMONICS: usize = TABLE_LEN / 2;
pub const WAVETABLE_MIPS: usize = 9;
pub const WAVETABLE_TABLE_COUNT: usize = 8;
const SILENT_BLOCKS: u32 = 16;

struct TableSpec {
    name: &'static str,
    amps: &'static [f32],
    phases: &'static [f32],
}

const NO_PHASES: &[f32] = &[];

const DIGITAL_PHASES: &[f32] = &[
    0.13, 2.71, 1.05, 4.42, 0.77, 5.31, 2.18, 3.94, 1.62, 4.88, 0.41, 2.02, 5.77, 3.11, 0.92, 4.25,
];

const TABLES: [TableSpec; WAVETABLE_TABLE_COUNT] = [
    TableSpec {
        name: "saw",
        amps: &[1.0],
        phases: NO_PHASES,
    },
    TableSpec {
        name: "square",
        amps: &[1.0],
        phases: NO_PHASES,
    },
    TableSpec {
        name: "organ",
        amps: &[1.0, 0.0, 0.55, 0.0, 0.3, 0.0, 0.22, 0.0, 0.16],
        phases: NO_PHASES,
    },
    TableSpec {
        name: "vocal-ah",
        amps: &[1.0, 0.35, 0.9, 0.5, 0.75, 0.3, 0.35, 0.2, 0.25, 0.15],
        phases: NO_PHASES,
    },
    TableSpec {
        name: "vocal-ee",
        amps: &[
            1.0, 0.2, 0.15, 0.1, 0.12, 0.1, 0.2, 0.35, 0.5, 0.45, 0.3, 0.2,
        ],
        phases: NO_PHASES,
    },
    TableSpec {
        name: "hollow",
        amps: &[1.0, 0.0, 0.33, 0.0, 0.2, 0.0, 0.14, 0.0, 0.11, 0.0, 0.09],
        phases: NO_PHASES,
    },
    TableSpec {
        name: "pulse-wide",
        amps: &[1.0],
        phases: NO_PHASES,
    },
    TableSpec {
        name: "digital",
        amps: &[1.0],
        phases: DIGITAL_PHASES,
    },
];

pub struct WavetableBank {
    tables: Vec<Vec<Vec<f32>>>,
}

impl WavetableBank {
    fn build() -> Self {
        let mut tables = Vec::with_capacity(WAVETABLE_TABLE_COUNT);

        for spec in &TABLES {
            let mut mips = Vec::with_capacity(WAVETABLE_MIPS);

            for mip in 0..WAVETABLE_MIPS {
                let budget = (MAX_HARMONICS >> mip).max(1);
                let mut table = vec![0.0f32; TABLE_LEN];

                for harmonic in 1..=budget {
                    let amplitude = match spec.name {
                        "saw" => 1.0 / harmonic as f32,
                        "square" => {
                            if harmonic % 2 == 1 {
                                1.0 / harmonic as f32
                            } else {
                                0.0
                            }
                        }
                        "pulse-wide" => {
                            let width = 0.25f32;
                            let value = (core::f32::consts::PI * harmonic as f32 * width)
                                .sin()
                                .abs()
                                / harmonic as f32
                                / width;

                            value * 0.5
                        }
                        "digital" => {
                            if harmonic <= spec.amps.len() {
                                spec.amps[harmonic - 1] / libm::sqrtf(harmonic as f32)
                            } else {
                                0.0
                            }
                        }
                        _ => {
                            if harmonic <= spec.amps.len() {
                                spec.amps[harmonic - 1]
                            } else {
                                0.0
                            }
                        }
                    };

                    if amplitude == 0.0 {
                        continue;
                    }

                    let phase = if spec.phases.is_empty() {
                        0.0
                    } else {
                        spec.phases[(harmonic - 1) % spec.phases.len()]
                    };

                    for (index, sample) in table.iter_mut().enumerate() {
                        let angle = core::f32::consts::TAU * harmonic as f32 * index as f32
                            / TABLE_LEN as f32
                            + phase;

                        *sample += amplitude * libm::cosf(angle);
                    }
                }

                mips.push(table);
            }

            tables.push(mips);
        }

        WavetableBank { tables }
    }

    fn table(&self, table: usize, mip: usize) -> &[f32] {
        &self.tables[table.min(WAVETABLE_TABLE_COUNT - 1)][mip.min(WAVETABLE_MIPS - 1)]
    }
}

pub fn wavetable_bank() -> Arc<WavetableBank> {
    static BANK: OnceLock<Arc<WavetableBank>> = OnceLock::new();

    BANK.get_or_init(|| Arc::new(WavetableBank::build()))
        .clone()
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct WavetableParams {
    pub table: u8,
    pub position: f32,
    pub morph_lfo_rate_hz: f32,
    pub morph_lfo_amount: f32,
    pub level: f32,
    pub voices: u8,
    pub transpose_semitones: i8,
    pub fine_cents: f32,
    pub amp_env: EnvelopeParams,
    pub velocity_amp: f32,
    #[serde(default)]
    pub glide_s: f32,
}

impl Default for WavetableParams {
    fn default() -> Self {
        Self {
            table: 0,
            position: 0.0,
            morph_lfo_rate_hz: 0.0,
            morph_lfo_amount: 0.0,
            level: 0.85,
            voices: 4,
            transpose_semitones: 0,
            fine_cents: 0.0,
            amp_env: EnvelopeParams {
                attack_s: 0.01,
                decay_s: 0.4,
                sustain: 0.8,
                release_s: 0.4,
            },
            velocity_amp: 0.6,
            glide_s: 0.0,
        }
    }
}

impl WavetableParams {
    pub fn validate(&self) -> Result<(), String> {
        if !self.glide_s.is_finite() || !(0.0..=2.0).contains(&self.glide_s) {
            return Err("glideS must be within 0..2".into());
        }

        if self.table >= WAVETABLE_TABLE_COUNT as u8 {
            return Err(format!("table must be within 0..{WAVETABLE_TABLE_COUNT}"));
        }

        for (name, value) in [
            ("position", self.position),
            ("morphLfoAmount", self.morph_lfo_amount),
            ("velocityAmp", self.velocity_amp),
        ] {
            if !value.is_finite() || !(0.0..=1.0).contains(&value) {
                return Err(format!("{name} must be within 0..1"));
            }
        }

        if !self.morph_lfo_rate_hz.is_finite() || !(0.0..=20.0).contains(&self.morph_lfo_rate_hz) {
            return Err("morphLfoRateHz must be within 0..20".into());
        }

        if !self.level.is_finite() || !(0.0..=1.5).contains(&self.level) {
            return Err("level must be within 0..1.5".into());
        }

        if !(1..=MAX_WAVETABLE_VOICES).contains(&self.voices) {
            return Err(format!("voices must be within 1..{MAX_WAVETABLE_VOICES}"));
        }

        if !(-24..=24).contains(&self.transpose_semitones) {
            return Err("transposeSemitones must be within -24..24".into());
        }

        if !self.fine_cents.is_finite() || !(-100.0..=100.0).contains(&self.fine_cents) {
            return Err("fineCents must be within -100..100".into());
        }

        self.amp_env.validate("ampEnv")
    }
}

struct WavetableVoice {
    phase: f32,
    lfo_phase: f32,
    frequency: f32,
    pitch: PitchGlide,
    note_id: u64,
    envelope: Adsr,
    gate: bool,
    silent_blocks: u32,
    active: bool,
    started: u64,
}

impl WavetableVoice {
    fn new(sample_rate: f32) -> Self {
        Self {
            phase: 0.0,
            lfo_phase: 0.0,
            frequency: 220.0,
            pitch: PitchGlide::new(57.0),
            note_id: 0,
            envelope: Adsr::new(sample_rate),
            gate: false,
            silent_blocks: 0,
            active: false,
            started: 0,
        }
    }
}

pub struct WavetableInstrument {
    params: WavetableParams,
    bank: Arc<WavetableBank>,
    voices: Vec<WavetableVoice>,
    age: u64,
    bend_semitones: f32,
    performance: PerformanceControls,
    sustain: bool,
    gain: f32,
}

impl WavetableInstrument {
    pub fn new(params: WavetableParams, gain_db: f32) -> Self {
        let voices = (0..params.voices)
            .map(|_| WavetableVoice::new(48_000.0))
            .collect();

        Self {
            params,
            bank: wavetable_bank(),
            voices,
            age: 0,
            bend_semitones: 0.0,
            performance: PerformanceControls::new(),
            sustain: false,
            gain: gain_from_db(gain_db),
        }
    }

    fn note_on(&mut self, start: NoteStart) {
        self.age += 1;

        let note = start.pitch as f32;

        if start.slur {
            let held = self
                .voices
                .iter()
                .enumerate()
                .filter(|(_, voice)| voice.active && voice.gate)
                .max_by_key(|(_, voice)| voice.started)
                .map(|(index, _)| index);

            if let Some(index) = held {
                let glide = start.glide.then(|| glide_seconds(self.params.glide_s));
                let voice = &mut self.voices[index];

                voice.pitch.go(note, glide, INTERNAL_SAMPLE_RATE as f32);
                voice.frequency = note_to_frequency(voice.pitch.value());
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
        let normalized = start.velocity as f32 / 127.0;

        {
            let voice = &mut self.voices[index];
            let params = &self.params;

            voice.pitch.jump(note);
            voice.frequency = note_to_frequency(note);
            voice.note_id = start.id;
            voice.envelope.set_times(
                params.amp_env.attack_s,
                params.amp_env.decay_s,
                params.amp_env.sustain,
                params.amp_env.release_s,
            );
            voice.envelope.note_on(
                (1.0 - params.velocity_amp + params.velocity_amp * normalized).clamp(0.0, 1.0),
            );
            voice.gate = true;
            voice.active = true;
            voice.silent_blocks = 0;
            voice.started = age;
            voice.phase = 0.0;
        }
    }

    fn set_sustain(&mut self, value: u8) {
        self.sustain = value >= 64;

        if self.sustain {
            return;
        }

        for voice in &mut self.voices {
            if voice.active && !voice.gate && voice.envelope.stage() != Stage::Release {
                voice.envelope.note_off();
            }
        }
    }

    fn note_off(&mut self, id: u64, pitch: u8) {
        for voice in &mut self.voices {
            let matches = if id == 0 {
                (voice.pitch.target() - pitch as f32).abs() < 0.5
            } else {
                voice.note_id == id
            };

            if !voice.active || !voice.gate || !matches {
                continue;
            }

            voice.gate = false;

            if !self.sustain {
                voice.envelope.note_off();
            }
        }
    }

    fn mip_for(frequency: f32) -> usize {
        let allowed = (24_000.0 / frequency.max(1.0)).floor().max(1.0) as usize;

        if allowed >= MAX_HARMONICS {
            return 0;
        }

        let mut mip = 0;

        while mip + 1 < WAVETABLE_MIPS && (MAX_HARMONICS >> mip) > allowed {
            mip += 1;
        }

        mip
    }

    #[inline(always)]
    fn read_table(table: &[f32], phase: f32) -> f32 {
        let position = phase * TABLE_LEN as f32;
        let index = position as usize % TABLE_LEN;
        let next = (index + 1) % TABLE_LEN;
        let fraction = position - position.floor();

        table[index] * (1.0 - fraction) + table[next] * fraction
    }
}

impl Instrument for WavetableInstrument {
    fn render(&mut self, events: &[SplitEvent], out: &mut [f32], _sample_rate: f32) {
        let frames = out.len() / 2;
        let mut event_index = 0usize;
        let base = self.params.table as f32 / (WAVETABLE_TABLE_COUNT - 1).max(1) as f32;

        for frame in 0..frames {
            while let Some(event) = events.get(event_index) {
                if event.frame > frame {
                    break;
                }

                match event.kind {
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

                event_index += 1;
            }

            let (expression, vibrato) = self.performance.tick(48_000.0);
            let params = &self.params;
            let bank = &self.bank;
            let bend_factor = libm::exp2f(
                (self.bend_semitones
                    + vibrato
                    + params.transpose_semitones as f32
                    + params.fine_cents / 100.0)
                    / 12.0,
            );
            let mut mixed = 0.0f32;

            for voice in &mut self.voices {
                if !voice.active {
                    continue;
                }

                let envelope = voice.envelope.tick();

                let lfo = if params.morph_lfo_rate_hz > 0.0 {
                    let value = libm::sinf(voice.lfo_phase * core::f32::consts::TAU);

                    voice.lfo_phase += params.morph_lfo_rate_hz / 48_000.0;

                    if voice.lfo_phase >= 1.0 {
                        voice.lfo_phase -= 1.0;
                    }

                    value * params.morph_lfo_amount
                } else {
                    0.0
                };
                let position = (base + params.position * (1.0 - base) + lfo).clamp(0.0, 1.0);
                let bank_position = position * (WAVETABLE_TABLE_COUNT - 1) as f32;
                let low = bank_position.floor() as usize;
                let high = (low + 1).min(WAVETABLE_TABLE_COUNT - 1);
                let fraction = bank_position - bank_position.floor();
                if voice.pitch.is_sliding() {
                    voice.frequency = note_to_frequency(voice.pitch.tick());
                }

                let frequency = voice.frequency * bend_factor;
                let mip = WavetableInstrument::mip_for(frequency);
                let sample = WavetableInstrument::read_table(bank.table(low, mip), voice.phase)
                    * (1.0 - fraction)
                    + WavetableInstrument::read_table(bank.table(high, mip), voice.phase)
                        * fraction;

                mixed += sample * envelope;

                voice.phase += frequency / 48_000.0;

                if voice.phase >= 1.0 {
                    voice.phase -= 1.0;
                }

                if !voice.gate && !voice.envelope.is_active() {
                    voice.silent_blocks += 1;

                    if voice.silent_blocks >= SILENT_BLOCKS {
                        voice.active = false;
                    }
                } else {
                    voice.silent_blocks = 0;
                }
            }

            let output = mixed * params.level * expression * self.gain;

            out[frame * 2] = output;
            out[frame * 2 + 1] = output;
        }

        while let Some(event) = events.get(event_index) {
            match event.kind {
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

            event_index += 1;
        }
    }

    fn reset(&mut self) {
        for voice in &mut self.voices {
            voice.active = false;
            voice.gate = false;
            voice.envelope.kill();
        }

        self.sustain = false;
        self.performance.reset();
    }

    fn is_active(&self) -> bool {
        self.voices.iter().any(|voice| voice.active)
    }
}

pub struct WavetableFactory;

impl InstrumentFactory for WavetableFactory {
    fn create(
        &self,
        plan: &crate::plan::InstrumentPlan,
        _sample_rate: f32,
    ) -> Result<Box<dyn Instrument>, String> {
        let params: WavetableParams = serde_json::from_value(plan.params.clone())
            .map_err(|error| format!("wavetable params: {error}"))?;

        params.validate()?;

        Ok(Box::new(WavetableInstrument::new(params, plan.gain_db)))
    }
}

pub fn wavetable_plan(params: WavetableParams, gain_db: f32) -> crate::plan::InstrumentPlan {
    crate::plan::InstrumentPlan {
        kind: WAVETABLE.into(),
        gain_db,
        params: serde_json::to_value(params).expect("wavetable params"),
    }
}

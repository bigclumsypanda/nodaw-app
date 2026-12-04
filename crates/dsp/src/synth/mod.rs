mod ladder;
pub mod lfo;
pub mod osc;
pub mod params;
pub(crate) mod voice;

use crate::dsp::glide::glide_seconds;
use crate::dsp::{gain_from_db, PerformanceControls};
use crate::instruments::NoteStart;
use crate::plan::InstrumentPlan;
use crate::traits::{Instrument, InstrumentFactory, ParamId, SplitEvent, SplitEventKind};

use lfo::Lfo;
use voice::{SynthVoice, MAX_SYNTH_VOICES};

pub use params::{
    OscParams, SynthFilterMode, SynthFilterParams, SynthLfoParams, SynthParams, SYNTH,
};

const MAX_HELD_NOTES: usize = 16;

pub fn synth_plan(params: SynthParams, gain_db: f32) -> InstrumentPlan {
    InstrumentPlan {
        kind: SYNTH.into(),
        gain_db,
        params: serde_json::to_value(params).expect("synth params serialize"),
    }
}

pub struct SynthInstrument {
    params: SynthParams,
    voices: Vec<SynthVoice>,
    lfo: Lfo,
    performance: PerformanceControls,
    gain: f32,
    bend: f32,
    sustain: bool,
    age_counter: u64,
    cutoff_curve: Vec<f32>,
    base_cutoff: f32,
    last_note: f32,
    last_velocity: f32,
    held: Vec<(u8, u64)>,
}

impl SynthInstrument {
    fn new(params: SynthParams, gain_db: f32, sample_rate: f32) -> Self {
        let mut voices = Vec::with_capacity(MAX_SYNTH_VOICES);

        for index in 0..MAX_SYNTH_VOICES {
            voices.push(SynthVoice::new(
                &params,
                sample_rate,
                index as u64 * 0x9e37_79b9,
            ));
        }

        Self {
            lfo: Lfo::new(params.lfo.shape, params.lfo.rate_hz),
            performance: PerformanceControls::new(),
            gain: gain_from_db(gain_db),
            bend: 0.0,
            sustain: false,
            age_counter: 0,
            cutoff_curve: Vec::with_capacity(256),
            base_cutoff: params.filter.cutoff_hz,
            last_note: -1.0,
            last_velocity: 0.8,
            held: Vec::with_capacity(MAX_HELD_NOTES),
            params,
            voices,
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
            } => self.note_on(NoteStart::new(id, pitch, velocity, articulation, glide)),
            SplitEventKind::NoteOff { id, pitch } => self.note_off(id, pitch),
            SplitEventKind::Control { controller, value } => self.set_controller(controller, value),
            SplitEventKind::PitchBend { semitones } => self.set_bend(semitones),
            SplitEventKind::Midi { .. } => {}
        }
    }

    fn push_held(&mut self, note: u8, id: u64) {
        if self.held.len() >= MAX_HELD_NOTES {
            self.held.remove(0);
        }

        self.held.push((note, id));
    }

    fn glide_for(&self, glide: bool) -> Option<f32> {
        if glide {
            return Some(glide_seconds(self.params.glide_s));
        }

        self.mono_portamento()
    }

    fn mono_portamento(&self) -> Option<f32> {
        (self.params.mono && self.params.glide_s > 0.0).then_some(self.params.glide_s)
    }

    fn note_on(&mut self, start: NoteStart) {
        let age = self.age_counter;
        self.age_counter = self.age_counter.wrapping_add(1);
        let glide = self.glide_for(start.glide);

        if self.params.mono {
            self.mono_note_on(start, age, glide);

            return;
        }

        if start.slur {
            if let Some(index) = self.held_voice() {
                self.voices[index].note_on(
                    start.pitch,
                    start.id,
                    start.velocity,
                    self.bend,
                    age,
                    glide,
                    false,
                );

                return;
            }
        }

        let selected = self
            .voices
            .iter()
            .position(|voice| !voice.is_active())
            .unwrap_or_else(|| {
                let mut oldest = 0usize;
                let mut age = u64::MAX;

                for (index, voice) in self.voices.iter().enumerate() {
                    if voice.age() < age {
                        age = voice.age();
                        oldest = index;
                    }
                }

                oldest
            });

        self.voices[selected].note_on(
            start.pitch,
            start.id,
            start.velocity,
            self.bend,
            age,
            None,
            true,
        );
    }

    fn mono_note_on(&mut self, start: NoteStart, age: u64, glide: Option<f32>) {
        let legato_change = (self.params.legato || start.slur) && !self.held.is_empty();
        let velocity = if legato_change {
            self.last_velocity
        } else {
            start.velocity as f32 / 127.0
        };
        let glide = if self.last_note >= 0.0 { glide } else { None };

        self.push_held(start.pitch, start.id);
        self.voices[0].note_on(
            start.pitch,
            start.id,
            (velocity * 127.0).round().clamp(1.0, 127.0) as u8,
            self.bend,
            age,
            glide,
            !legato_change,
        );
        self.last_note = start.pitch as f32;
        self.last_velocity = velocity;
    }

    fn held_voice(&self) -> Option<usize> {
        self.voices
            .iter()
            .enumerate()
            .filter(|(_, voice)| voice.is_held())
            .max_by_key(|(_, voice)| voice.age())
            .map(|(index, _)| index)
    }

    fn note_off(&mut self, id: u64, note: u8) {
        let held = self
            .held
            .iter()
            .rposition(|&(held_note, held_id)| held_id == id || (id == 0 && held_note == note));

        if let Some(position) = held {
            self.held.remove(position);
        }

        if self.params.mono {
            if self.held.is_empty() {
                self.voices[0].note_off();
            } else {
                let (next_note, next_id) = self.held[self.held.len() - 1];
                let retrigger = !self.params.legato;

                let glide = self.mono_portamento();

                self.voices[0].note_on(
                    next_note,
                    next_id,
                    (self.last_velocity * 127.0).round().clamp(1.0, 127.0) as u8,
                    self.bend,
                    self.age_counter,
                    glide,
                    retrigger,
                );
                self.age_counter = self.age_counter.wrapping_add(1);
                self.last_note = next_note as f32;
            }

            if !self.sustain {
                self.voices[0].release_sustained();
            }

            return;
        }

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
        if self.performance.control(controller, value) || controller != 64 {
            return;
        }

        self.sustain = value >= 64;

        if !self.sustain {
            for voice in &mut self.voices {
                voice.release_sustained();
            }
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

impl Instrument for SynthInstrument {
    fn render(&mut self, events: &[SplitEvent], out: &mut [f32], sample_rate: f32) {
        let frames = out.len() / 2;
        let mut cursor = 0usize;

        for index in 0..frames {
            while cursor < events.len() && events[cursor].frame <= index {
                self.apply(events[cursor].kind);
                cursor += 1;
            }

            let lfo_value = self.lfo.next(sample_rate);
            let cutoff_base = self
                .cutoff_curve
                .get(index)
                .filter(|value| value.is_finite())
                .copied()
                .unwrap_or(self.base_cutoff);
            let (expression, wheel_vibrato) = self.performance.tick(sample_rate);
            let mut left = 0.0f32;
            let mut right = 0.0f32;

            for voice in &mut self.voices {
                if voice.is_active() {
                    let (voice_left, voice_right) = voice.next(
                        sample_rate,
                        &self.params,
                        cutoff_base,
                        lfo_value,
                        wheel_vibrato,
                        expression,
                    );

                    left += voice_left;
                    right += voice_right;
                }
            }

            out[index * 2] = left * self.gain;
            out[index * 2 + 1] = right * self.gain;
        }
    }

    fn set_param_curve(&mut self, param: ParamId, curve: &[f32]) {
        if param != ParamId::CutoffHz {
            return;
        }

        self.cutoff_curve.clear();

        if curve.is_empty() {
            self.base_cutoff = self.params.filter.cutoff_hz;
        } else {
            self.cutoff_curve.extend_from_slice(curve);
        }
    }

    fn handle_event(&mut self, event: SplitEventKind) {
        self.apply(event);
    }

    fn reset(&mut self) {
        for voice in &mut self.voices {
            voice.silence();
        }

        self.lfo.reset();
        self.performance.reset();
        self.bend = 0.0;
        self.sustain = false;
        self.age_counter = 0;
        self.base_cutoff = self.params.filter.cutoff_hz;
        self.cutoff_curve.clear();
        self.last_note = -1.0;
        self.last_velocity = 0.8;
        self.held.clear();
    }

    fn is_active(&self) -> bool {
        self.voices.iter().any(SynthVoice::is_active)
    }
}

pub struct SynthFactory;

impl InstrumentFactory for SynthFactory {
    fn create(
        &self,
        plan: &InstrumentPlan,
        sample_rate: f32,
    ) -> Result<Box<dyn Instrument>, String> {
        if plan.kind != SYNTH {
            return Err(format!("unknown instrument kind `{}`", plan.kind));
        }

        let params: SynthParams = serde_json::from_value(plan.params.clone())
            .map_err(|error| format!("invalid synth params: {error}"))?;

        params.validate()?;

        Ok(Box::new(SynthInstrument::new(
            params,
            plan.gain_db,
            sample_rate,
        )))
    }
}

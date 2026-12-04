use std::ptr::NonNull;

use fx_sys::{
    nodaw_elements_create, nodaw_elements_destroy, nodaw_elements_process, nodaw_elements_reset,
    NodawElements, NodawElementsControl,
};

use super::params::ElementsParams;
use crate::dsp::glide::{glide_seconds, PitchGlide};
use crate::dsp::performance::{expression_gain, CC_EXPRESSION, CC_MODULATION};
use crate::dsp::rational::{Interpolator2to3, GROUP_DELAY_48K};
use crate::dsp::{gain_from_db, Smoothed};
use crate::instruments::NoteStart;
use crate::traits::{Instrument, SplitEvent, SplitEventKind};

const BLOCK_32K: usize = 16;
const BLOCK: usize = 24;
const BLOCK_RATE: f32 = 32_000.0 / BLOCK_32K as f32;
const SILENT_BLOCKS: u32 = 96;
const SILENCE: f32 = 1.0e-4;
const WHEEL_TIMBRE: f32 = 0.35;
const OUTPUT_GAIN: f32 = 1.5;
const CONTROL_RAMP_BLOCKS: u32 = 10;
const SEED: u32 = 0x31e1_e3e7;

struct Part(NonNull<NodawElements>);

// SAFETY: a part is used by one thread at a time (the instrument that owns it).
unsafe impl Send for Part {}

impl Part {
    fn new(seed: u32) -> Result<Self, String> {
        // SAFETY: plain constructor; null means failure.
        let handle = unsafe { nodaw_elements_create(seed) };

        NonNull::new(handle)
            .map(Self)
            .ok_or_else(|| "the modal voice could not be created".to_owned())
    }

    fn process(
        &mut self,
        control: &NodawElementsControl,
        main: &mut [f32; BLOCK_32K],
        aux: &mut [f32; BLOCK_32K],
    ) {
        // SAFETY: the handle is live; both buffers hold BLOCK_32K frames.
        unsafe {
            nodaw_elements_process(
                self.0.as_ptr(),
                control,
                main.as_mut_ptr(),
                aux.as_mut_ptr(),
                BLOCK_32K as i32,
            )
        };
    }

    fn reset(&mut self) {
        // SAFETY: the handle is live; reset does not allocate.
        unsafe { nodaw_elements_reset(self.0.as_ptr()) };
    }
}

impl Drop for Part {
    fn drop(&mut self) {
        // SAFETY: created by nodaw_elements_create and dropped once.
        unsafe { nodaw_elements_destroy(self.0.as_ptr()) };
    }
}

struct Voice {
    part: Part,
    pitch: PitchGlide,
    note_id: u64,
    velocity: f32,
    gate: bool,
    sustain_hold: bool,
    // The part strikes on a rising gate only: a new unslurred note on an open gate closes it for one block.
    retrigger: bool,
    gate_sent: bool,
    active: bool,
    started: u64,
    silent_blocks: u32,
}

pub struct ElementsInstrument {
    params: ElementsParams,
    voices: Vec<Voice>,
    expression: Smoothed,
    wheel: Smoothed,
    bend_semitones: f32,
    sustain: bool,
    age: u64,
    left: Interpolator2to3,
    right: Interpolator2to3,
    carry_left: [f32; BLOCK],
    carry_right: [f32; BLOCK],
    carry_pos: usize,
    gain: f32,
}

impl ElementsInstrument {
    pub fn new(params: ElementsParams, gain_db: f32) -> Result<Self, String> {
        let count = if params.mono { 1 } else { params.voices };
        let voices = (0..count)
            .map(|index| {
                Ok(Voice {
                    part: Part::new(SEED ^ u32::from(index))?,
                    pitch: PitchGlide::new(60.0),
                    note_id: 0,
                    velocity: 0.8,
                    gate: false,
                    sustain_hold: false,
                    retrigger: false,
                    gate_sent: false,
                    active: false,
                    started: 0,
                    silent_blocks: 0,
                })
            })
            .collect::<Result<Vec<_>, String>>()?;

        Ok(Self {
            params,
            voices,
            expression: Smoothed::new(1.0),
            wheel: Smoothed::new(0.0),
            bend_semitones: 0.0,
            sustain: false,
            age: 0,
            left: Interpolator2to3::new(),
            right: Interpolator2to3::new(),
            carry_left: [0.0; BLOCK],
            carry_right: [0.0; BLOCK],
            carry_pos: BLOCK,
            gain: gain_from_db(gain_db),
        })
    }

    fn render_block(&mut self) {
        let params = self.params;
        let expression = self.expression.tick();
        let wheel = self.wheel.tick() * WHEEL_TIMBRE;
        let mut mix_left = [0.0f32; BLOCK_32K];
        let mut mix_right = [0.0f32; BLOCK_32K];

        for voice in &mut self.voices {
            if !voice.active {
                continue;
            }

            let level = 1.0 - params.velocity_amp + params.velocity_amp * voice.velocity;
            let gate = (voice.gate || voice.sustain_hold) && !voice.retrigger;
            let control = NodawElementsControl {
                gate: i32::from(gate),
                note: voice.pitch.tick() + self.bend_semitones,
                strength: voice.velocity,
                envelope_shape: params.contour,
                bow_level: params.bow * expression,
                bow_timbre: (params.bow_timbre + wheel).min(1.0),
                blow_level: params.blow * expression,
                blow_meta: params.blow_flow,
                blow_timbre: (params.blow_timbre + wheel).min(1.0),
                strike_level: params.strike,
                strike_meta: params.strike_mallet,
                strike_timbre: (params.strike_timbre + wheel).min(1.0),
                geometry: params.geometry,
                brightness: params.brightness,
                damping: params.damping,
                position: params.position,
                space: params.space,
            };
            let mut main = [0.0f32; BLOCK_32K];
            let mut aux = [0.0f32; BLOCK_32K];

            voice.part.process(&control, &mut main, &mut aux);
            voice.retrigger = false;
            voice.gate_sent = gate;

            let mut peak = 0.0f32;

            for index in 0..BLOCK_32K {
                peak = peak.max(main[index].abs()).max(aux[index].abs());
                mix_left[index] += main[index] * level;
                mix_right[index] += aux[index] * level;
            }

            let sounding = voice.gate || voice.sustain_hold;

            if !sounding && peak < SILENCE {
                voice.silent_blocks += 1;

                if voice.silent_blocks >= SILENT_BLOCKS {
                    voice.active = false;
                }
            } else {
                voice.silent_blocks = 0;
            }
        }

        self.left.process(&mix_left, &mut self.carry_left);
        self.right.process(&mix_right, &mut self.carry_right);
        self.carry_pos = 0;
    }

    fn note_on(&mut self, start: NoteStart) {
        self.age += 1;

        let note = self.params.note_for(start.pitch);
        let slur = start.slur || self.params.mono;

        if slur {
            if let Some(index) = self.held_voice() {
                let glide = (start.glide || self.params.mono && self.params.glide_s > 0.0)
                    .then(|| glide_seconds(self.params.glide_s));
                let age = self.age;
                let voice = &mut self.voices[index];

                voice.pitch.go(note, glide, BLOCK_RATE);
                voice.note_id = start.id;
                voice.started = age;

                return;
            }
        }

        let index = self.free_voice();
        let age = self.age;
        let voice = &mut self.voices[index];

        voice.retrigger = voice.active && voice.gate_sent;
        voice.pitch.jump(note);
        voice.note_id = start.id;
        voice.velocity = f32::from(start.velocity) / 127.0;
        voice.gate = true;
        voice.sustain_hold = false;
        voice.active = true;
        voice.started = age;
        voice.silent_blocks = 0;
    }

    fn held_voice(&self) -> Option<usize> {
        self.voices
            .iter()
            .enumerate()
            .filter(|(_, voice)| voice.active && voice.gate)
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
        let note = self.params.note_for(pitch);

        for voice in &mut self.voices {
            let matches = if id == 0 {
                (voice.pitch.target() - note).abs() < 0.5
            } else {
                voice.note_id == id
            };

            if !voice.active || !voice.gate || !matches {
                continue;
            }

            voice.gate = false;
            voice.sustain_hold = self.sustain;
        }
    }

    fn set_sustain(&mut self, value: u8) {
        self.sustain = value >= 64;

        if !self.sustain {
            for voice in &mut self.voices {
                voice.sustain_hold = false;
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
                controller: CC_EXPRESSION,
                value,
            } => self
                .expression
                .set_target(expression_gain(value), CONTROL_RAMP_BLOCKS),
            SplitEventKind::Control {
                controller: CC_MODULATION,
                value,
            } => self
                .wheel
                .set_target(f32::from(value.min(127)) / 127.0, CONTROL_RAMP_BLOCKS),
            SplitEventKind::Control { .. } | SplitEventKind::Midi { .. } => {}
            SplitEventKind::PitchBend { semitones } => self.bend_semitones = semitones,
        }
    }
}

impl Instrument for ElementsInstrument {
    fn render(&mut self, events: &[SplitEvent], out: &mut [f32], _sample_rate: f32) {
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
            let scale = OUTPUT_GAIN * self.params.level * self.gain;

            for offset in 0..chunk {
                if self.carry_pos >= BLOCK {
                    self.render_block();
                }

                let frame = (cursor + offset) * 2;

                out[frame] = self.carry_left[self.carry_pos] * scale;
                out[frame + 1] = self.carry_right[self.carry_pos] * scale;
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

    fn handle_event(&mut self, event: SplitEventKind) {
        self.handle(event);
    }

    fn reset(&mut self) {
        for voice in &mut self.voices {
            voice.part.reset();
            voice.active = false;
            voice.gate = false;
            voice.sustain_hold = false;
            voice.retrigger = false;
            voice.gate_sent = false;
            voice.silent_blocks = 0;
        }

        self.expression.snap(1.0);
        self.wheel.snap(0.0);
        self.bend_semitones = 0.0;
        self.sustain = false;
        self.age = 0;
        self.left.reset();
        self.right.reset();
        self.carry_pos = BLOCK;
    }

    fn latency_frames(&self) -> u32 {
        GROUP_DELAY_48K as u32
    }

    fn is_active(&self) -> bool {
        self.voices.iter().any(|voice| voice.active)
    }
}

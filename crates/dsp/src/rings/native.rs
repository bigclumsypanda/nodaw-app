use std::ptr::NonNull;

use fx_sys::{
    nodaw_rings_create, nodaw_rings_destroy, nodaw_rings_process, nodaw_rings_reset, NodawRings,
    NodawRingsControl,
};

use super::params::{RingsExciter, RingsParams};
use crate::dsp::{gain_from_db, PerformanceControls};
use crate::instruments::NoteStart;
use crate::plan::INTERNAL_SAMPLE_RATE;
use crate::traits::{Instrument, SplitEvent, SplitEventKind};

const BLOCK: usize = 24;
const SILENT_BLOCKS: u32 = 96;
const SILENCE: f32 = 1.0e-4;
const ATTACK_FRAMES: u32 = 96;
const NOISE_BRIGHTNESS_FLOOR: f32 = 0.3;
const NOISE_BURST_FRAMES: u32 = 192;
const OUTPUT_GAIN: f32 = 2.0;
const SEED: u32 = 0x5a17_c0de;

struct Part(NonNull<NodawRings>);

// SAFETY: a part is used by one thread at a time (the instrument that owns it).
unsafe impl Send for Part {}

impl Part {
    fn new(model: i32, seed: u32) -> Result<Self, String> {
        // SAFETY: plain constructor; null means failure.
        let handle = unsafe { nodaw_rings_create(model, seed) };

        NonNull::new(handle)
            .map(Self)
            .ok_or_else(|| "the resonator part could not be created".to_owned())
    }

    fn process(
        &mut self,
        control: &NodawRingsControl,
        input: Option<&[f32; BLOCK]>,
        out: &mut [f32; BLOCK],
        aux: &mut [f32; BLOCK],
    ) {
        let input = input.map_or(std::ptr::null(), |samples| samples.as_ptr());

        // SAFETY: the handle is live; every buffer holds BLOCK frames.
        unsafe {
            nodaw_rings_process(
                self.0.as_ptr(),
                control,
                input,
                out.as_mut_ptr(),
                aux.as_mut_ptr(),
                BLOCK as i32,
            )
        };
    }

    fn reset(&mut self) {
        // SAFETY: the handle is live; reset does not allocate.
        unsafe { nodaw_rings_reset(self.0.as_ptr()) };
    }
}

impl Drop for Part {
    fn drop(&mut self) {
        // SAFETY: created by nodaw_rings_create and dropped once.
        unsafe { nodaw_rings_destroy(self.0.as_ptr()) };
    }
}

struct Voice {
    part: Part,
    note: f32,
    note_id: u64,
    velocity: f32,
    held: bool,
    sustain_hold: bool,
    strike: bool,
    noise_left: u32,
    attack: u32,
    active: bool,
    started: u64,
    silent_blocks: u32,
}

impl Voice {
    fn new(model: i32, seed: u32) -> Result<Self, String> {
        Ok(Self {
            part: Part::new(model, seed)?,
            note: 60.0,
            note_id: 0,
            velocity: 0.8,
            held: false,
            sustain_hold: false,
            strike: false,
            noise_left: 0,
            attack: 0,
            active: false,
            started: 0,
            silent_blocks: 0,
        })
    }
}

// Parts run 24-frame blocks; the mixed block is carried across engine buffers so output is independent of block size.
pub struct RingsInstrument {
    params: RingsParams,
    voices: Vec<Voice>,
    performance: PerformanceControls,
    bend_semitones: f32,
    vibrato: f32,
    sustain: bool,
    age: u64,
    noise: u32,
    carry_left: [f32; BLOCK],
    carry_right: [f32; BLOCK],
    carry_pos: usize,
    gain: f32,
}

impl RingsInstrument {
    pub fn new(params: RingsParams, gain_db: f32) -> Result<Self, String> {
        let voices = (0..params.voices)
            .map(|index| Voice::new(params.model.index(), SEED ^ u32::from(index)))
            .collect::<Result<Vec<_>, _>>()?;

        Ok(Self {
            params,
            voices,
            performance: PerformanceControls::new(),
            bend_semitones: 0.0,
            vibrato: 0.0,
            sustain: false,
            age: 0,
            noise: SEED,
            carry_left: [0.0; BLOCK],
            carry_right: [0.0; BLOCK],
            carry_pos: BLOCK,
            gain: gain_from_db(gain_db),
        })
    }

    fn render_block(&mut self) {
        self.carry_left = [0.0; BLOCK];
        self.carry_right = [0.0; BLOCK];

        let params = self.params;
        let pitch_offset = self.bend_semitones + self.vibrato;
        let inner = 0.5 + 0.5 * params.width;
        let outer = 0.5 - 0.5 * params.width;

        for voice in &mut self.voices {
            if !voice.active {
                continue;
            }

            let sounding = voice.held || voice.sustain_hold;
            let control = NodawRingsControl {
                structure: params.structure,
                brightness: Self::excitation_brightness(&params, voice.velocity),
                damping: if sounding {
                    params.damping
                } else {
                    params.damping.min(params.release_damping)
                },
                position: params.position,
                note: voice.note + pitch_offset,
                strum: i32::from(voice.strike),
                internal_exciter: i32::from(params.exciter == RingsExciter::Strike),
            };
            let burst = (voice.noise_left > 0).then(|| Self::burst(&mut self.noise, voice));
            let mut out = [0.0f32; BLOCK];
            let mut aux = [0.0f32; BLOCK];

            voice
                .part
                .process(&control, burst.as_ref(), &mut out, &mut aux);
            voice.strike = false;

            let level = 1.0 - params.velocity_amp + params.velocity_amp * voice.velocity;
            let mut peak = 0.0f32;

            for index in 0..BLOCK {
                let ramp = 1.0 - voice.attack as f32 / ATTACK_FRAMES as f32;

                voice.attack = voice.attack.saturating_sub(1);

                let (first, second) = (out[index] * level * ramp, aux[index] * level * ramp);

                peak = peak.max(first.abs()).max(second.abs());
                self.carry_left[index] += first * inner + second * outer;
                self.carry_right[index] += second * inner + first * outer;
            }

            if peak < SILENCE && voice.noise_left == 0 {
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

    fn excitation_brightness(params: &RingsParams, velocity: f32) -> f32 {
        let struck = (params.brightness + params.hardness * (velocity - 0.7) * 0.6).clamp(0.0, 1.0);

        match params.exciter {
            RingsExciter::Strike => struck,
            RingsExciter::Noise => NOISE_BRIGHTNESS_FLOOR + (1.0 - NOISE_BRIGHTNESS_FLOOR) * struck,
        }
    }

    fn burst(noise: &mut u32, voice: &mut Voice) -> [f32; BLOCK] {
        let mut block = [0.0f32; BLOCK];

        for sample in &mut block {
            if voice.noise_left == 0 {
                break;
            }

            *noise = noise.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);

            let white = (*noise >> 8) as f32 / (1u32 << 24) as f32 * 2.0 - 1.0;
            let envelope = voice.noise_left as f32 / NOISE_BURST_FRAMES as f32;

            *sample = white * envelope * envelope * (0.3 + 0.7 * voice.velocity);
            voice.noise_left -= 1;
        }

        block
    }

    fn note_on(&mut self, start: NoteStart) {
        self.age += 1;

        let index = self.free_voice();
        let age = self.age;
        let note = self.params.note_for(start.pitch);
        let voice = &mut self.voices[index];

        voice.note = note;
        voice.note_id = start.id;
        voice.velocity = f32::from(start.velocity) / 127.0;
        voice.held = true;
        voice.sustain_hold = false;
        voice.strike = true;
        voice.attack = ATTACK_FRAMES;
        voice.noise_left = if self.params.exciter == RingsExciter::Noise {
            NOISE_BURST_FRAMES
        } else {
            0
        };
        voice.active = true;
        voice.started = age;
        voice.silent_blocks = 0;
    }

    fn free_voice(&self) -> usize {
        if let Some(index) = self.voices.iter().position(|voice| !voice.active) {
            return index;
        }

        self.voices
            .iter()
            .enumerate()
            .filter(|(_, voice)| !voice.held)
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
                (voice.note - note).abs() < 0.5
            } else {
                voice.note_id == id
            };

            if !voice.active || !voice.held || !matches {
                continue;
            }

            voice.held = false;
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
            SplitEventKind::Control { controller, value } => {
                self.performance.control(controller, value);
            }
            SplitEventKind::PitchBend { semitones } => self.bend_semitones = semitones,
            SplitEventKind::Midi { .. } => {}
        }
    }
}

impl Instrument for RingsInstrument {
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

            for offset in 0..chunk {
                let (expression, vibrato) = self.performance.tick(INTERNAL_SAMPLE_RATE as f32);

                self.vibrato = vibrato;

                if self.carry_pos >= BLOCK {
                    self.render_block();
                }

                let scale = OUTPUT_GAIN * self.params.level * expression * self.gain;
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
            voice.held = false;
            voice.sustain_hold = false;
            voice.strike = false;
            voice.noise_left = 0;
            voice.attack = 0;
            voice.silent_blocks = 0;
        }

        self.performance.reset();
        self.bend_semitones = 0.0;
        self.vibrato = 0.0;
        self.sustain = false;
        self.age = 0;
        self.noise = SEED;
        self.carry_pos = BLOCK;
    }

    fn is_active(&self) -> bool {
        self.voices.iter().any(|voice| voice.active)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_noise_burst_is_symmetric_around_zero() {
        let mut noise = SEED;
        let mut values = Vec::new();

        for _ in 0..512 {
            let mut voice = Voice::new(0, SEED).expect("part");

            voice.noise_left = NOISE_BURST_FRAMES;
            voice.velocity = 1.0;

            while voice.noise_left > 0 {
                values.extend(RingsInstrument::burst(&mut noise, &mut voice));
            }
        }

        let mean = values.iter().map(|value| f64::from(*value)).sum::<f64>() / values.len() as f64;
        let low = values.iter().copied().fold(f32::MAX, f32::min);
        let high = values.iter().copied().fold(f32::MIN, f32::max);

        assert!(mean.abs() < 0.01, "mean {mean}");
        assert!(low >= -1.0 && high <= 1.0, "range {low}..{high}");
        assert!(
            low < -0.5 && high > 0.5,
            "the burst must swing both ways: {low}..{high}"
        );
    }
}

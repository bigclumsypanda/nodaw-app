// Port of the ZzFX v1.3 synthesis loop (MIT, Frank Force); libm math keeps native and wasm samples identical.

use crate::zzfx::params::ZzfxParams;

pub const ZZFX_MASTER_VOLUME: f32 = 0.3;

pub const MAX_ZZFX_SECONDS: f32 = 5.0;

const PI2: f32 = core::f32::consts::TAU;

struct ZzfxScaled {
    volume: f32,
    frequency: f32,
    randomness: f32,
    slide: f32,
    delta_slide: f32,
    attack: f32,
    decay: f32,
    sustain: f32,
    release: f32,
    delay: f32,
    length: usize,
    shape: u32,
    shape_curve: f32,
    noise: f32,
    modulation: f32,
    pitch_jump: f32,
    pitch_jump_time: f32,
    repeat_time: usize,
    bit_crush: usize,
    tremolo: f32,
    sustain_volume: f32,
}

impl ZzfxScaled {
    fn new(params: &ZzfxParams, sample_rate: f32) -> Self {
        let attack = params.attack * sample_rate + 9.0;
        let decay = params.decay * sample_rate;
        let sustain = params.sustain * sample_rate;
        let release = params.release * sample_rate;
        let delay = params.delay * sample_rate;
        let total = attack + decay + sustain + release + delay;
        let cap = MAX_ZZFX_SECONDS * sample_rate;

        Self {
            volume: params.volume * ZZFX_MASTER_VOLUME,
            frequency: params.frequency * PI2 / sample_rate,
            randomness: params.randomness,
            slide: params.slide * 500.0 * PI2 / sample_rate / sample_rate,
            delta_slide: params.delta_slide * 500.0 * PI2
                / (sample_rate * sample_rate * sample_rate),
            attack,
            decay,
            sustain,
            release,
            delay,
            length: total.min(cap) as usize,
            shape: params.shape as u32,
            shape_curve: params.shape_curve,
            noise: params.noise,
            modulation: params.modulation * PI2 / sample_rate,
            pitch_jump: params.pitch_jump * PI2 / sample_rate,
            pitch_jump_time: params.pitch_jump_time * sample_rate,
            repeat_time: (params.repeat_time * sample_rate) as usize,
            bit_crush: (params.bit_crush * 100.0) as usize,
            tremolo: params.tremolo,
            sustain_volume: params.sustain_volume,
        }
    }

    fn ring_len(&self) -> usize {
        if self.delay <= 0.0 || self.delay >= self.length as f32 {
            0
        } else {
            self.delay.ceil() as usize
        }
    }
}

pub(crate) struct ZzfxSynth {
    scaled: ZzfxScaled,
    frequency: f32,
    start_frequency: f32,
    slide: f32,
    start_slide: f32,
    t: f32,
    modulation_time: f32,
    position: usize,
    crush: usize,
    jump: u32,
    repeat: usize,
    sample: f32,
    ring: Vec<f32>,
    ring_pos: usize,
}

impl ZzfxSynth {
    pub(crate) fn new(params: &ZzfxParams, sample_rate: f32) -> Self {
        let scaled = ZzfxScaled::new(params, sample_rate);
        let ring = vec![0.0; scaled.ring_len()];
        let position = scaled.length;

        Self {
            scaled,
            frequency: 0.0,
            start_frequency: 0.0,
            slide: 0.0,
            start_slide: 0.0,
            t: 0.0,
            modulation_time: 0.0,
            position,
            crush: 0,
            jump: 1,
            repeat: 0,
            sample: 0.0,
            ring,
            ring_pos: 0,
        }
    }

    // `random` is the seeded jitter draw in [0, 1).
    pub(crate) fn trigger(&mut self, random: f32) {
        let frequency = self.scaled.frequency
            * (1.0 + self.scaled.randomness * 2.0 * random - self.scaled.randomness);

        self.frequency = frequency;
        self.start_frequency = frequency;
        self.slide = self.scaled.slide;
        self.start_slide = self.scaled.slide;
        self.t = 0.0;
        self.modulation_time = 0.0;
        self.position = 0;
        self.crush = 0;
        self.jump = 1;
        self.repeat = 0;
        self.sample = 0.0;
        self.ring_pos = 0;
    }

    pub(crate) fn silence(&mut self) {
        self.position = self.scaled.length;
    }

    pub(crate) fn is_active(&self) -> bool {
        self.position < self.scaled.length
    }

    pub(crate) fn next(&mut self) -> f32 {
        if !self.is_active() {
            return 0.0;
        }

        let index = self.position;

        self.crush += 1;

        if self.scaled.bit_crush == 0 || self.crush.is_multiple_of(self.scaled.bit_crush) {
            let shaped = self.shape_sample();
            let curved = sign(shaped) * libm::powf(libm::fabsf(shaped), self.scaled.shape_curve);
            let enveloped = self.tremolo(index) * curved * self.envelope(index);

            self.sample = self.apply_delay(index, enveloped);
        }

        self.advance(index);
        self.ring_write(self.sample);
        self.position = index + 1;

        self.sample * self.scaled.volume
    }

    fn shape_sample(&self) -> f32 {
        match self.scaled.shape {
            0 => libm::sinf(self.t),
            1 => 1.0 - 4.0 * libm::fabsf(libm::roundf(self.t / PI2) - self.t / PI2),
            2 => 1.0 - (2.0 * self.t / PI2 % 2.0 + 2.0) % 2.0,
            3 => libm::tanf(self.t).clamp(-1.0, 1.0),
            _ => libm::sinf(self.t * self.t),
        }
    }

    fn envelope(&self, index: usize) -> f32 {
        let i = index as f32;
        let attack = self.scaled.attack;
        let decay = self.scaled.decay;
        let sustain = self.scaled.sustain;
        let length = self.scaled.length as f32;
        let delay = self.scaled.delay;

        if i < attack {
            i / attack
        } else if i < attack + decay {
            1.0 - (i - attack) / decay * (1.0 - self.scaled.sustain_volume)
        } else if i < attack + decay + sustain {
            self.scaled.sustain_volume
        } else if i < length - delay {
            (length - i - delay) / self.scaled.release * self.scaled.sustain_volume
        } else {
            0.0
        }
    }

    fn tremolo(&self, index: usize) -> f32 {
        if self.scaled.repeat_time == 0 {
            return 1.0;
        }

        1.0 - self.scaled.tremolo
            + self.scaled.tremolo * libm::sinf(PI2 * index as f32 / self.scaled.repeat_time as f32)
    }

    fn apply_delay(&self, index: usize, sample: f32) -> f32 {
        let delay = self.scaled.delay;

        if delay <= 0.0 {
            return sample;
        }

        if (index as f32) < delay {
            return sample * 0.5;
        }

        let delayed = if self.ring.is_empty() {
            0.0
        } else {
            self.ring[self.ring_pos]
        };
        let factor = if (index as f32) < self.scaled.length as f32 - delay {
            1.0
        } else {
            (self.scaled.length as f32 - index as f32) / delay
        };

        sample * 0.5 + factor * delayed * 0.5
    }

    fn advance(&mut self, index: usize) {
        self.slide += self.scaled.delta_slide;
        self.frequency += self.slide;
        let f = self.frequency * libm::cosf(self.scaled.modulation * self.modulation_time);
        self.modulation_time += 1.0;

        let mut step = f;

        if self.scaled.noise != 0.0 {
            let i = index as f32;
            step += f * self.scaled.noise * libm::sinf(i * i * i * i * i);
        }

        self.t += step;

        if self.jump != 0 {
            self.jump += 1;

            if self.jump as f32 > self.scaled.pitch_jump_time {
                self.frequency += self.scaled.pitch_jump;
                self.start_frequency += self.scaled.pitch_jump;
                self.jump = 0;
            }
        }

        if self.scaled.repeat_time != 0 {
            self.repeat += 1;

            if self.repeat.is_multiple_of(self.scaled.repeat_time) {
                self.frequency = self.start_frequency;
                self.slide = self.start_slide;
                self.jump = self.jump.max(1);
            }
        }
    }

    fn ring_write(&mut self, value: f32) {
        if self.ring.is_empty() {
            return;
        }

        self.ring[self.ring_pos] = value;
        self.ring_pos += 1;

        if self.ring_pos >= self.ring.len() {
            self.ring_pos = 0;
        }
    }
}

#[inline(always)]
fn sign(value: f32) -> f32 {
    if value < 0.0 {
        -1.0
    } else {
        1.0
    }
}

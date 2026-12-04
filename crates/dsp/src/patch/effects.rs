use crate::dsp::flush_denormal;
use crate::fx::reverb::{Allpass, Comb};

pub(crate) struct Distortion {
    tone_coeff: f32,
    mix: f32,
    lowpass: f32,
}

impl Distortion {
    pub(crate) fn new(tone: f32, mix: f32, sample_rate: f32) -> Self {
        let cutoff = 200.0 * libm::exp2f(tone * 6.0);
        let tone_coeff = 1.0 - libm::expf(-core::f32::consts::TAU * cutoff / sample_rate);

        Self {
            tone_coeff,
            mix,
            lowpass: 0.0,
        }
    }

    #[inline(always)]
    pub(crate) fn next(&mut self, input: f32, drive: f32) -> f32 {
        let shaped = libm::tanhf(input * (1.0 + 15.0 * drive));
        let lowpass = self.lowpass + self.tone_coeff * (shaped - self.lowpass);

        self.lowpass = flush_denormal(lowpass);

        input * (1.0 - self.mix) + lowpass * self.mix
    }

    pub(crate) fn reset(&mut self) {
        self.lowpass = 0.0;
    }
}

pub(crate) struct Chorus {
    buffer: Vec<f32>,
    write: usize,
    phase: f64,
    rate_hz: f32,
    mix: f32,
    sample_rate: f32,
}

impl Chorus {
    pub(crate) fn new(rate_hz: f32, mix: f32, sample_rate: f32) -> Self {
        let length = (0.030 * sample_rate).ceil() as usize + 2;

        Self {
            buffer: vec![0.0; length],
            write: 0,
            phase: 0.0,
            rate_hz,
            mix,
            sample_rate,
        }
    }

    #[inline(always)]
    pub(crate) fn next(&mut self, input: f32, depth: f32) -> f32 {
        let modulation = libm::sin(self.phase * core::f64::consts::TAU) as f32;

        self.phase += (self.rate_hz / self.sample_rate) as f64;

        if self.phase >= 1.0 {
            self.phase -= self.phase.floor();
        }

        let delay = (0.012 + depth * 0.006 * modulation) * self.sample_rate;
        let length = self.buffer.len();
        let mut read = self.write as f32 - delay;

        if read < 0.0 {
            read += length as f32;
        }

        let index = read as usize;
        let fraction = read - index as f32;
        let next_index = if index + 1 >= length { 0 } else { index + 1 };
        let delayed = self.buffer[index] * (1.0 - fraction) + self.buffer[next_index] * fraction;

        self.buffer[self.write] = flush_denormal(input);
        self.write += 1;

        if self.write >= length {
            self.write = 0;
        }

        input * (1.0 - self.mix) + delayed * self.mix
    }

    pub(crate) fn reset(&mut self) {
        self.buffer.fill(0.0);
        self.write = 0;
        self.phase = 0.0;
    }
}

pub(crate) struct Reverb {
    combs: [Comb; 4],
    allpasses: [Allpass; 2],
}

impl Reverb {
    pub(crate) fn new(room: f32, damp: f32, sample_rate: f32) -> Self {
        let scale = sample_rate / 44_100.0;
        let feedback = 0.70 + 0.18 * room;

        Self {
            combs: [1116usize, 1188, 1277, 1356]
                .map(|tuning| Comb::new(scaled_tuning(tuning, scale), feedback, damp)),
            allpasses: [556usize, 441].map(|tuning| Allpass::new(scaled_tuning(tuning, scale))),
        }
    }

    #[inline(always)]
    pub(crate) fn next(&mut self, input: f32, mix: f32) -> f32 {
        let mut wet = 0.0f32;

        for comb in &mut self.combs {
            wet += comb.process(input);
        }

        for allpass in &mut self.allpasses {
            wet = allpass.process(wet);
        }

        input * (1.0 - mix) + wet * mix
    }

    pub(crate) fn reset(&mut self) {
        for comb in &mut self.combs {
            comb.reset();
        }

        for allpass in &mut self.allpasses {
            allpass.reset();
        }
    }
}

fn scaled_tuning(tuning: usize, scale: f32) -> usize {
    ((tuning as f32 * scale).round() as usize).max(1)
}

use crate::dsp::{flush_denormal, Noise, Svf};

use super::models::DrumModel;
use super::params::DrumParams;

fn decay_coeff(seconds: f32, sample_rate: f32) -> f32 {
    if seconds <= 0.0 {
        return 0.0;
    }

    libm::expf(-1.0 / (seconds * sample_rate))
}

fn velocity_scale(velocity: f32) -> f32 {
    let clamped = velocity.clamp(0.0, 1.0);

    clamped * clamped * 0.6 + clamped * 0.4
}

const CLAP_BURSTS: u8 = 4;
const BURST_S: f32 = 0.0035;
const TAIL_LEVEL: f32 = 0.55;
const CLAP_SCALE: f32 = 5.2;
const PERC_SCALE: f32 = 1.8;

pub(crate) struct ClapModel {
    noise: Noise,
    band: Svf,
    sample_rate: f32,
    time: f32,
    bursts: u8,
    burst: f32,
    tail: f32,
    burst_coeff: f32,
    tail_coeff: f32,
    velocity: f32,
    active: bool,
}

impl ClapModel {
    pub(crate) fn new(sample_rate: f32, seed: u64) -> Self {
        Self {
            noise: Noise::new(seed),
            band: Svf::new(1_100.0, 1.4),
            sample_rate,
            time: 0.0,
            bursts: 0,
            burst: 0.0,
            tail: 0.0,
            burst_coeff: decay_coeff(BURST_S, sample_rate),
            tail_coeff: 0.0,
            velocity: 0.0,
            active: false,
        }
    }
}

impl DrumModel for ClapModel {
    fn trigger(&mut self, params: &DrumParams, velocity: f32, _note: u8) {
        let p = &params.clap;

        self.time = 0.0;
        self.bursts = 0;
        self.velocity = velocity_scale(velocity);
        self.band.set_cutoff(p.tone_hz);
        self.band.set_resonance(1.4);
        self.tail_coeff = decay_coeff(p.decay_s, self.sample_rate);
        self.active = true;
    }

    fn render(&mut self, params: &DrumParams, out: &mut [f32]) {
        let spread = (params.clap.spread_ms / 1_000.0).max(0.001);

        for sample in out.iter_mut() {
            if self.active && self.bursts < CLAP_BURSTS && self.time >= spread * self.bursts as f32
            {
                self.burst = 1.0;
                self.bursts += 1;

                if self.bursts == CLAP_BURSTS {
                    self.tail = TAIL_LEVEL;
                }
            }

            self.time += 1.0 / self.sample_rate;

            let (_, band, _) = self
                .band
                .next_outputs(self.sample_rate, self.noise.next_f32());
            let envelope = self.burst.max(self.tail);

            self.burst *= self.burst_coeff;
            self.tail *= self.tail_coeff;
            *sample = flush_denormal(band * envelope * self.velocity);
        }
    }

    fn placement(&self, params: &DrumParams) -> (f32, f32) {
        (
            CLAP_SCALE * crate::dsp::gain_from_db(params.clap.level_db),
            params.clap.pan,
        )
    }

    fn reset(&mut self) {
        self.band.reset();
        self.time = 0.0;
        self.bursts = 0;
        self.burst = 0.0;
        self.tail = 0.0;
        self.active = false;
    }
}

pub(crate) struct PercModel {
    carrier: f64,
    modulator: f64,
    amp: f32,
    mod_env: f32,
    noise: Noise,
    sample_rate: f32,
    amp_coeff: f32,
    mod_coeff: f32,
    frequency: f32,
}

impl PercModel {
    pub(crate) fn new(sample_rate: f32, seed: u64) -> Self {
        Self {
            carrier: 0.0,
            modulator: 0.0,
            amp: 0.0,
            mod_env: 0.0,
            noise: Noise::new(seed),
            sample_rate,
            amp_coeff: 0.0,
            mod_coeff: 0.0,
            frequency: 800.0,
        }
    }
}

impl DrumModel for PercModel {
    fn trigger(&mut self, params: &DrumParams, velocity: f32, note: u8) {
        let p = &params.perc;
        let semitones = (note as f32 - 60.0).clamp(-24.0, 24.0);

        self.mod_env = 1.0;
        self.amp = velocity_scale(velocity);
        self.amp_coeff = decay_coeff(p.decay_s, self.sample_rate);
        self.mod_coeff = decay_coeff(p.decay_s * 0.35, self.sample_rate);
        self.frequency = p.tune_hz * libm::exp2f(semitones / 12.0);
    }

    fn render(&mut self, params: &DrumParams, out: &mut [f32]) {
        let p = &params.perc;
        let carrier_inc = self.frequency as f64 / self.sample_rate as f64;
        let modulator_inc = (self.frequency * p.fm_ratio) as f64 / self.sample_rate as f64;

        for sample in out.iter_mut() {
            self.carrier = (self.carrier + carrier_inc).fract();
            self.modulator = (self.modulator + modulator_inc).fract();

            let modulation = libm::sin(self.modulator * core::f64::consts::TAU) as f32
                * p.fm_amount
                * self.mod_env;
            let value = libm::sin(self.carrier * core::f64::consts::TAU + modulation as f64) as f32
                + self.noise.next_f32() * p.noise_mix;

            self.mod_env *= self.mod_coeff;
            self.amp *= self.amp_coeff;
            *sample = flush_denormal(value * self.amp);
        }
    }

    fn placement(&self, params: &DrumParams) -> (f32, f32) {
        (
            PERC_SCALE * crate::dsp::gain_from_db(params.perc.level_db),
            params.perc.pan,
        )
    }

    fn reset(&mut self) {
        self.carrier = 0.0;
        self.modulator = 0.0;
        self.amp = 0.0;
        self.mod_env = 0.0;
    }
}

use mi_plaits_dsp::drums::analog_bass_drum::AnalogBassDrum;
use mi_plaits_dsp::drums::analog_snare_drum::AnalogSnareDrum;
use mi_plaits_dsp::drums::synthetic_bass_drum::SyntheticBassDrum;
use mi_plaits_dsp::drums::synthetic_snare_drum::SyntheticSnareDrum;
use mi_plaits_dsp::fx::overdrive::Overdrive;

use super::params::{DrumCircuit, DrumParams};

pub(crate) trait DrumModel: Send {
    fn trigger(&mut self, params: &DrumParams, velocity: f32, note: u8);
    fn render(&mut self, params: &DrumParams, out: &mut [f32]);
    fn placement(&self, params: &DrumParams) -> (f32, f32);
    fn reset(&mut self);
}

pub(crate) mod scale {
    pub const ANALOG_KICK: f32 = 2.24;
    pub const SYNTHETIC_KICK: f32 = 1.99;
    pub const ANALOG_SNARE: f32 = 1.96;
    pub const SYNTHETIC_SNARE: f32 = 2.06;
    pub const TOM: f32 = 3.6;
}

pub(crate) fn velocity_gain(velocity: f32) -> f32 {
    let clamped = velocity.clamp(0.0, 1.0);

    libm::sqrtf(clamped * clamped * 0.6 + clamped * 0.4)
}

fn samples(seconds: f32, sample_rate: f32) -> f32 {
    (seconds * sample_rate).max(1.0)
}

// Plaits' 808 kick and tom: decay sets the resonator's Q; a resonator of Q rings with time constant Q / (π f).
fn analog_bass_decay(frequency_hz: f32, decay_s: f32, sample_rate: f32) -> f32 {
    let f0 = frequency_hz / sample_rate;
    let q = (core::f32::consts::PI * frequency_hz * decay_s - 1.0).max(0.0) / f0;

    (libm::log2f((q / 1_500.0).max(1.0e-6)) * 12.0 / 80.0).clamp(0.0, 1.0)
}

pub(crate) struct KickModel {
    analog: AnalogBassDrum,
    synthetic: SyntheticBassDrum,
    overdrive: Overdrive,
    sample_rate: f32,
    trigger: bool,
    accent: f32,
    circuit: DrumCircuit,
}

impl KickModel {
    pub(crate) fn new(sample_rate: f32) -> Self {
        let mut model = Self {
            analog: AnalogBassDrum::new(),
            synthetic: SyntheticBassDrum::new(),
            overdrive: Overdrive::new(),
            sample_rate,
            trigger: false,
            accent: 0.0,
            circuit: DrumCircuit::Analog,
        };

        model.reset();

        model
    }
}

impl DrumModel for KickModel {
    fn trigger(&mut self, params: &DrumParams, velocity: f32, _note: u8) {
        self.trigger = true;
        self.accent = velocity.clamp(0.0, 1.0);
        self.circuit = params.kick.model.unwrap_or_default();
    }

    fn render(&mut self, params: &DrumParams, out: &mut [f32]) {
        let p = &params.kick;
        let f0 = p.tune_hz / self.sample_rate;
        let tone = 0.2 + 0.6 * p.click.clamp(0.0, 1.0);
        let sweep = (p.pitch_sweep / 4.0).clamp(0.0, 1.0);
        let trigger = core::mem::take(&mut self.trigger);

        match self.circuit {
            DrumCircuit::Analog => {
                let decay = analog_bass_decay(p.tune_hz, p.decay_s, self.sample_rate);

                self.analog.render(
                    false,
                    trigger,
                    self.accent,
                    f0,
                    tone,
                    decay,
                    sweep,
                    p.drive * 0.5,
                    out,
                );
                self.overdrive
                    .process(0.5 + 0.4 * p.drive.clamp(0.0, 1.0), out);
            }
            DrumCircuit::Synthetic => {
                // Its body envelope has a time constant of 20 ms × 2^(5 · decay²).
                let ratio = samples(p.decay_s, self.sample_rate) / (0.02 * self.sample_rate);
                let decay = libm::sqrtf((libm::log2f(ratio.max(1.0)) / 5.0).clamp(0.0, 1.0));

                self.synthetic.render(
                    false,
                    trigger,
                    self.accent,
                    f0,
                    tone,
                    decay,
                    p.drive * 0.6,
                    sweep,
                    0.3,
                    out,
                );
            }
        }
    }

    fn placement(&self, params: &DrumParams) -> (f32, f32) {
        let scale = match self.circuit {
            DrumCircuit::Analog => scale::ANALOG_KICK,
            DrumCircuit::Synthetic => scale::SYNTHETIC_KICK,
        };

        (
            scale * velocity_gain(self.accent) * crate::dsp::gain_from_db(params.kick.level_db),
            params.kick.pan,
        )
    }

    fn reset(&mut self) {
        self.analog.init(self.sample_rate);
        self.synthetic.init(self.sample_rate);
        self.overdrive.init();
        self.trigger = false;
    }
}

pub(crate) struct SnareModel {
    analog: AnalogSnareDrum,
    synthetic: SyntheticSnareDrum,
    sample_rate: f32,
    trigger: bool,
    accent: f32,
    circuit: DrumCircuit,
}

impl SnareModel {
    pub(crate) fn new(sample_rate: f32) -> Self {
        let mut model = Self {
            analog: AnalogSnareDrum::new(),
            synthetic: SyntheticSnareDrum::new(),
            sample_rate,
            trigger: false,
            accent: 0.0,
            circuit: DrumCircuit::Analog,
        };

        model.reset();

        model
    }
}

impl DrumModel for SnareModel {
    fn trigger(&mut self, params: &DrumParams, velocity: f32, _note: u8) {
        self.trigger = true;
        self.accent = velocity.clamp(0.0, 1.0);
        self.circuit = params.snare.model.unwrap_or_default();
    }

    fn render(&mut self, params: &DrumParams, out: &mut [f32]) {
        let p = &params.snare;
        let f0 = p.tone_hz / self.sample_rate;
        let snappy = (1.0 - p.tone_mix).clamp(0.0, 1.0);
        let snap = p.snap.clamp(0.0, 1.0);
        let decay_samples = samples(p.decay_s, self.sample_rate);
        let trigger = core::mem::take(&mut self.trigger);

        match self.circuit {
            DrumCircuit::Analog => {
                // The noise envelope's time constant is 1 / (0.0017 × 2^(-decay · (50 + 10 · snappy) / 12)) samples.
                let decay = (12.0 * libm::log2f((0.0017 * decay_samples).max(1.0e-6))
                    / (50.0 + 10.0 * snappy))
                    .clamp(0.0, 1.0);

                self.analog.render(
                    false,
                    trigger,
                    self.accent,
                    f0,
                    snap * 0.6,
                    decay,
                    snappy,
                    out,
                );
            }
            DrumCircuit::Synthetic => {
                // The snare envelope's time constant is 10 ms × 2^((60 · decay + 7 · snappy) / 12).
                let ratio = decay_samples / (0.01 * self.sample_rate);
                let decay =
                    ((12.0 * libm::log2f(ratio.max(1.0e-6)) - 7.0 * snappy) / 60.0).clamp(0.0, 1.0);

                let wires = (snappy + (snap - 0.5) * 0.5).clamp(0.0, 1.0);

                self.synthetic
                    .render(false, trigger, self.accent, f0, snap, decay, wires, out);
            }
        }
    }

    fn placement(&self, params: &DrumParams) -> (f32, f32) {
        let scale = match self.circuit {
            DrumCircuit::Analog => scale::ANALOG_SNARE,
            DrumCircuit::Synthetic => scale::SYNTHETIC_SNARE,
        };

        (
            scale * velocity_gain(self.accent) * crate::dsp::gain_from_db(params.snare.level_db),
            params.snare.pan,
        )
    }

    fn reset(&mut self) {
        self.analog.init(self.sample_rate);
        self.synthetic.init(self.sample_rate);
        self.trigger = false;
    }
}

pub(crate) struct TomModel {
    drum: AnalogBassDrum,
    sample_rate: f32,
    trigger: bool,
    accent: f32,
    frequency: f32,
}

impl TomModel {
    pub(crate) fn new(sample_rate: f32) -> Self {
        let mut model = Self {
            drum: AnalogBassDrum::new(),
            sample_rate,
            trigger: false,
            accent: 0.0,
            frequency: 150.0,
        };

        model.reset();

        model
    }
}

impl DrumModel for TomModel {
    fn trigger(&mut self, params: &DrumParams, velocity: f32, note: u8) {
        let semitones = (note as f32 - 45.0).clamp(-12.0, 12.0);

        self.trigger = true;
        self.accent = velocity.clamp(0.0, 1.0);
        self.frequency = params.tom.tune_hz * libm::exp2f(semitones / 12.0);
    }

    fn render(&mut self, params: &DrumParams, out: &mut [f32]) {
        let p = &params.tom;
        let f0 = self.frequency / self.sample_rate;
        let decay = analog_bass_decay(self.frequency, p.decay_s, self.sample_rate);
        let tone = (0.35 + p.noise_mix).clamp(0.0, 1.0);
        let sweep = (p.pitch_sweep / 3.0).clamp(0.0, 1.0);
        let trigger = core::mem::take(&mut self.trigger);

        self.drum.render(
            false,
            trigger,
            self.accent,
            f0,
            tone,
            decay,
            sweep,
            0.0,
            out,
        );
    }

    fn placement(&self, params: &DrumParams) -> (f32, f32) {
        (
            scale::TOM * velocity_gain(self.accent) * crate::dsp::gain_from_db(params.tom.level_db),
            params.tom.pan,
        )
    }

    fn reset(&mut self) {
        self.drum.init(self.sample_rate);
        self.trigger = false;
    }
}

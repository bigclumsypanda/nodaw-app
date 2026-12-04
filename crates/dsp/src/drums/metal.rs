use mi_plaits_dsp::drums::hihat::{Hihat, NoiseType, VcaType};

use super::models::{velocity_gain, DrumModel};
use super::params::{DrumParams, HatParams};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum MetalKind {
    Closed,
    Open,
    Cymbal,
}

const RIDE_NOTES: [u8; 3] = [51, 53, 59];
const HAT_HZ: f32 = 260.0;
const CYMBAL_HZ: f32 = 180.0;
pub(crate) const MAX_BLOCK: usize = 32;
const HAT_SCALE: f32 = 3.9;
const CYMBAL_SCALE: f32 = 1.66;

pub(crate) struct MetalModel {
    kind: MetalKind,
    hihat: Hihat,
    sample_rate: f32,
    trigger: bool,
    accent: f32,
    ride: bool,
    temp_1: [f32; MAX_BLOCK],
    temp_2: [f32; MAX_BLOCK],
}

impl MetalModel {
    pub(crate) fn new(sample_rate: f32, kind: MetalKind) -> Self {
        let mut model = Self {
            kind,
            hihat: Hihat::new(),
            sample_rate,
            trigger: false,
            accent: 0.0,
            ride: false,
            temp_1: [0.0; MAX_BLOCK],
            temp_2: [0.0; MAX_BLOCK],
        };

        model.reset();

        model
    }

    fn pad<'a>(&self, params: &'a DrumParams) -> &'a HatParams {
        match self.kind {
            MetalKind::Closed => &params.hat_closed,
            MetalKind::Open => &params.hat_open,
            MetalKind::Cymbal => &params.cymbal,
        }
    }
}

impl DrumModel for MetalModel {
    fn trigger(&mut self, _params: &DrumParams, velocity: f32, note: u8) {
        self.trigger = true;
        self.accent = velocity.clamp(0.0, 1.0);
        self.ride = self.kind == MetalKind::Cymbal && RIDE_NOTES.contains(&note);
    }

    fn render(&mut self, params: &DrumParams, out: &mut [f32]) {
        let p = self.pad(params);
        let cymbal = self.kind == MetalKind::Cymbal;
        let decay_s = if self.ride {
            p.decay_s * 0.5
        } else {
            p.decay_s
        };
        // The VCA envelope's time constant is 2^(7 · decay) / 0.003 samples.
        let decay =
            (libm::log2f((0.003 * decay_s * self.sample_rate).max(1.0e-6)) / 7.0).clamp(0.0, 1.0);
        // The band-pass sits at 150 Hz × 2^(6 · tone).
        let tone_hz = if self.ride {
            p.tone_hz * 1.5
        } else {
            p.tone_hz
        };
        let tone = (libm::log2f((tone_hz / 150.0).max(1.0e-6)) / 6.0).clamp(0.0, 1.0);
        let noisiness = (1.0 - p.metallic).clamp(0.0, 1.0);
        let f0 = if cymbal { CYMBAL_HZ } else { HAT_HZ } / self.sample_rate;
        let frames = out.len().min(MAX_BLOCK);
        let trigger = core::mem::take(&mut self.trigger);

        self.hihat.render(
            false,
            trigger,
            self.accent,
            f0,
            tone,
            decay,
            noisiness,
            &mut self.temp_1[..frames],
            &mut self.temp_2[..frames],
            &mut out[..frames],
            if cymbal {
                NoiseType::RingMod
            } else {
                NoiseType::Square
            },
            if cymbal {
                VcaType::Linear
            } else {
                VcaType::Swing
            },
            !cymbal,
            false,
        );
    }

    fn placement(&self, params: &DrumParams) -> (f32, f32) {
        let p = self.pad(params);

        let scale = if self.kind == MetalKind::Cymbal {
            CYMBAL_SCALE
        } else {
            HAT_SCALE
        };

        (
            scale * velocity_gain(self.accent) * crate::dsp::gain_from_db(p.level_db),
            p.pan,
        )
    }

    fn reset(&mut self) {
        self.hihat.init(self.sample_rate);
        self.trigger = false;
    }
}

use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub enum LfoShape {
    Sine,
    Triangle,
    Saw,
    Square,
}

pub(crate) struct Lfo {
    phase: f64,
    rate_hz: f32,
    shape: LfoShape,
}

impl Lfo {
    pub(crate) fn new(shape: LfoShape, rate_hz: f32) -> Self {
        Self {
            phase: 0.0,
            rate_hz,
            shape,
        }
    }

    pub(crate) fn reset(&mut self) {
        self.phase = 0.0;
    }

    #[inline(always)]
    pub(crate) fn next(&mut self, sample_rate: f32) -> f32 {
        let value = match self.shape {
            LfoShape::Sine => libm::sin(self.phase * core::f64::consts::TAU) as f32,
            LfoShape::Triangle => (1.0 - 4.0 * (self.phase - 0.5).abs()) as f32,
            LfoShape::Saw => (2.0 * self.phase - 1.0) as f32,
            LfoShape::Square => {
                if self.phase < 0.5 {
                    1.0
                } else {
                    -1.0
                }
            }
        };

        self.phase += (self.rate_hz / sample_rate) as f64;

        if self.phase >= 1.0 {
            self.phase -= self.phase.floor();
        }

        value
    }
}

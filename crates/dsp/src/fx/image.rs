use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::dsp::Biquad;
use crate::traits::Effect;

pub const STEREO_IMAGE: &str = "stereoImage";

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct StereoImageParams {
    pub mono_below_hz: Option<f32>,
    pub width: f32,
}

struct Crossover {
    mid_low: [Biquad; 2],
    mid_high: [Biquad; 2],
    side_high: [Biquad; 2],
}

pub(crate) struct StereoImageEffect {
    crossover: Option<Crossover>,
    width: f32,
}

impl StereoImageEffect {
    pub(crate) fn new(params: &StereoImageParams, sample_rate: f32) -> Result<Self, String> {
        if !(0.0..=2.0).contains(&params.width) || !params.width.is_finite() {
            return Err("stereoImage width must be within 0..2".into());
        }

        if let Some(hz) = params.mono_below_hz {
            if !(40.0..=300.0).contains(&hz) || !hz.is_finite() {
                return Err("stereoImage monoBelowHz must be within 40..300".into());
            }
        }

        let butterworth = core::f32::consts::FRAC_1_SQRT_2;

        Ok(Self {
            crossover: params.mono_below_hz.map(|hz| {
                let low = Biquad::lowpass(sample_rate, hz, butterworth);
                let high = Biquad::highpass(sample_rate, hz, butterworth);

                Crossover {
                    mid_low: [low, low],
                    mid_high: [high, high],
                    side_high: [high, high],
                }
            }),
            width: params.width,
        })
    }
}

impl StereoImageEffect {
    fn cascade(filters: &mut [Biquad; 2], input: f32) -> f32 {
        let first = filters[0].next(input);

        filters[1].next(first)
    }
}

impl Effect for StereoImageEffect {
    fn render(&mut self, input: &[f32], output: &mut [f32], frames: usize, _sample_rate: f32) {
        for index in 0..frames {
            let (left, right) = (input[index * 2], input[index * 2 + 1]);
            let mut mid = (left + right) * 0.5;
            let mut side = (left - right) * 0.5;

            if let Some(crossover) = &mut self.crossover {
                mid = Self::cascade(&mut crossover.mid_low, mid)
                    + Self::cascade(&mut crossover.mid_high, mid);
                side = Self::cascade(&mut crossover.side_high, side);
            }

            side *= self.width;
            output[index * 2] = mid + side;
            output[index * 2 + 1] = mid - side;
        }
    }

    fn reset(&mut self) {
        if let Some(crossover) = &mut self.crossover {
            for filter in crossover
                .mid_low
                .iter_mut()
                .chain(&mut crossover.mid_high)
                .chain(&mut crossover.side_high)
            {
                filter.reset();
            }
        }
    }

    fn adopt(&mut self, next: &mut dyn Effect) -> bool {
        let Some(next) = next.as_any_mut().and_then(|any| any.downcast_mut::<Self>()) else {
            return false;
        };

        match (&mut self.crossover, &next.crossover) {
            (Some(own), Some(from)) => {
                for (filter, source) in own
                    .mid_low
                    .iter_mut()
                    .zip(&from.mid_low)
                    .chain(own.mid_high.iter_mut().zip(&from.mid_high))
                    .chain(own.side_high.iter_mut().zip(&from.side_high))
                {
                    filter.take_coefficients(source);
                }
            }
            (None, None) => {}
            _ => return false,
        }

        self.width = next.width;

        true
    }

    fn as_any_mut(&mut self) -> Option<&mut dyn std::any::Any> {
        Some(self)
    }
}

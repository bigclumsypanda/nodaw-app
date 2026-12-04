use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::dsp::Biquad;
use crate::plan::AutomationParam;
use crate::traits::Effect;

pub const HPF: &str = "hpf";
pub const EQ3: &str = "eq3";

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct HpfParams {
    pub cutoff_hz: f32,
    pub resonance: f32,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct Eq3Params {
    pub low_gain_db: f32,
    pub low_hz: f32,
    pub mid_gain_db: f32,
    pub mid_hz: f32,
    pub mid_q: f32,
    pub high_gain_db: f32,
    pub high_hz: f32,
}

pub(crate) struct HpfEffect {
    left: Biquad,
    right: Biquad,
}

impl HpfEffect {
    pub(crate) fn new(params: &HpfParams, sample_rate: f32) -> Result<Self, String> {
        if !(20.0..=2_000.0).contains(&params.cutoff_hz) || !params.cutoff_hz.is_finite() {
            return Err("hpf.cutoffHz must be within 20..2000".into());
        }

        if !(0.5..=4.0).contains(&params.resonance) || !params.resonance.is_finite() {
            return Err("hpf.resonance must be within 0.5..4".into());
        }

        Ok(Self {
            left: Biquad::highpass(sample_rate, params.cutoff_hz, params.resonance),
            right: Biquad::highpass(sample_rate, params.cutoff_hz, params.resonance),
        })
    }
}

impl Effect for HpfEffect {
    fn render(&mut self, input: &[f32], output: &mut [f32], frames: usize, _sample_rate: f32) {
        for index in 0..frames {
            output[index * 2] = self.left.next(input[index * 2]);
            output[index * 2 + 1] = self.right.next(input[index * 2 + 1]);
        }
    }

    fn reset(&mut self) {
        self.left.reset();
        self.right.reset();
    }

    fn adopt(&mut self, next: &mut dyn Effect) -> bool {
        let Some(next) = next.as_any_mut().and_then(|any| any.downcast_mut::<Self>()) else {
            return false;
        };

        self.left.take_coefficients(&next.left);
        self.right.take_coefficients(&next.right);

        true
    }

    fn as_any_mut(&mut self) -> Option<&mut dyn std::any::Any> {
        Some(self)
    }
}

pub(crate) struct Eq3Effect {
    bands: [[Biquad; 2]; 3],
}

impl Eq3Effect {
    pub(crate) fn new(params: &Eq3Params, sample_rate: f32) -> Result<Self, String> {
        for (name, gain) in [
            ("lowGainDb", params.low_gain_db),
            ("midGainDb", params.mid_gain_db),
            ("highGainDb", params.high_gain_db),
        ] {
            if !(-24.0..=24.0).contains(&gain) || !gain.is_finite() {
                return Err(format!("eq3.{name} must be within -24..24"));
            }
        }

        if !(20.0..=1_000.0).contains(&params.low_hz) || !params.low_hz.is_finite() {
            return Err("eq3.lowHz must be within 20..1000".into());
        }

        if !(100.0..=8_000.0).contains(&params.mid_hz) || !params.mid_hz.is_finite() {
            return Err("eq3.midHz must be within 100..8000".into());
        }

        if !(0.2..=8.0).contains(&params.mid_q) || !params.mid_q.is_finite() {
            return Err("eq3.midQ must be within 0.2..8".into());
        }

        if !(2_000.0..=18_000.0).contains(&params.high_hz) || !params.high_hz.is_finite() {
            return Err("eq3.highHz must be within 2000..18000".into());
        }

        Ok(Self {
            bands: [
                [
                    Biquad::low_shelf(sample_rate, params.low_hz, 0.71, params.low_gain_db),
                    Biquad::low_shelf(sample_rate, params.low_hz, 0.71, params.low_gain_db),
                ],
                [
                    Biquad::peaking(sample_rate, params.mid_hz, params.mid_q, params.mid_gain_db),
                    Biquad::peaking(sample_rate, params.mid_hz, params.mid_q, params.mid_gain_db),
                ],
                [
                    Biquad::high_shelf(sample_rate, params.high_hz, 0.71, params.high_gain_db),
                    Biquad::high_shelf(sample_rate, params.high_hz, 0.71, params.high_gain_db),
                ],
            ],
        })
    }
}

impl Effect for Eq3Effect {
    fn render(&mut self, input: &[f32], output: &mut [f32], frames: usize, _sample_rate: f32) {
        for index in 0..frames {
            let mut left = input[index * 2];
            let mut right = input[index * 2 + 1];

            for band in &mut self.bands {
                left = band[0].next(left);
                right = band[1].next(right);
            }

            output[index * 2] = left;
            output[index * 2 + 1] = right;
        }
    }

    fn reset(&mut self) {
        for band in &mut self.bands {
            band[0].reset();
            band[1].reset();
        }
    }

    fn adopt(&mut self, next: &mut dyn Effect) -> bool {
        let Some(next) = next.as_any_mut().and_then(|any| any.downcast_mut::<Self>()) else {
            return false;
        };

        if next.bands.len() != self.bands.len() {
            return false;
        }

        for (band, from) in self.bands.iter_mut().zip(next.bands.iter()) {
            band[0].take_coefficients(&from[0]);
            band[1].take_coefficients(&from[1]);
        }

        true
    }

    fn as_any_mut(&mut self) -> Option<&mut dyn std::any::Any> {
        Some(self)
    }
}

pub const PEQ: &str = "peq";
pub const PEQ_MAX_BANDS: usize = 8;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub enum PeqShape {
    Peak,
    LowShelf,
    HighShelf,
    LowCut,
    HighCut,
}

impl PeqShape {
    fn is_cut(self) -> bool {
        matches!(self, Self::LowCut | Self::HighCut)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct PeqBand {
    pub shape: PeqShape,
    pub hz: f32,
    pub gain_db: f32,
    pub q: f32,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct PeqParams {
    pub bands: Vec<PeqBand>,
}

pub(crate) struct PeqEffect {
    bands: Vec<[Biquad; 2]>,
    flat: Vec<bool>,
    live: Vec<PeqBand>,
    base: Vec<PeqBand>,
    sample_rate: f32,
}

impl PeqEffect {
    pub(crate) fn new(params: &PeqParams, sample_rate: f32) -> Result<Self, String> {
        if params.bands.len() > PEQ_MAX_BANDS {
            return Err(format!("peq takes at most {PEQ_MAX_BANDS} bands"));
        }

        let mut bands = Vec::with_capacity(params.bands.len());
        let flat = params
            .bands
            .iter()
            .map(|band| band.gain_db == 0.0 && !band.shape.is_cut())
            .collect();

        for band in &params.bands {
            if !(20.0..=20_000.0).contains(&band.hz) || !band.hz.is_finite() {
                return Err("peq band hz must be within 20..20000".into());
            }

            if !(-24.0..=24.0).contains(&band.gain_db) || !band.gain_db.is_finite() {
                return Err("peq band gainDb must be within -24..24".into());
            }

            if !(0.1..=10.0).contains(&band.q) || !band.q.is_finite() {
                return Err("peq band q must be within 0.1..10".into());
            }

            let filter = Self::filter(band, sample_rate);

            bands.push([filter, filter]);
        }

        Ok(Self {
            bands,
            flat,
            live: params.bands.clone(),
            base: params.bands.clone(),
            sample_rate,
        })
    }

    fn filter(band: &PeqBand, sample_rate: f32) -> Biquad {
        match band.shape {
            PeqShape::Peak => Biquad::peaking(sample_rate, band.hz, band.q, band.gain_db),
            PeqShape::LowShelf => Biquad::low_shelf(sample_rate, band.hz, band.q, band.gain_db),
            PeqShape::HighShelf => Biquad::high_shelf(sample_rate, band.hz, band.q, band.gain_db),
            PeqShape::LowCut => Biquad::highpass(sample_rate, band.hz, band.q),
            PeqShape::HighCut => Biquad::lowpass(sample_rate, band.hz, band.q),
        }
    }

    fn set_band(&mut self, index: usize, band: PeqBand) {
        let Some(filters) = self.bands.get_mut(index) else {
            return;
        };
        let flat = band.gain_db == 0.0 && !band.shape.is_cut();

        if self.flat[index] && !flat {
            filters[0].reset();
            filters[1].reset();
        }

        let filter = Self::filter(&band, self.sample_rate);

        filters[0].take_coefficients(&filter);
        filters[1].take_coefficients(&filter);
        self.flat[index] = flat;
        self.live[index] = band;
    }
}

impl Effect for PeqEffect {
    fn render(&mut self, input: &[f32], output: &mut [f32], frames: usize, _sample_rate: f32) {
        for index in 0..frames {
            let mut left = input[index * 2];
            let mut right = input[index * 2 + 1];

            for (band, flat) in self.bands.iter_mut().zip(&self.flat) {
                if *flat {
                    continue;
                }

                left = band[0].next(left);
                right = band[1].next(right);
            }

            output[index * 2] = left;
            output[index * 2 + 1] = right;
        }
    }

    fn reset(&mut self) {
        for band in &mut self.bands {
            band[0].reset();
            band[1].reset();
        }
    }

    fn adopt(&mut self, next: &mut dyn Effect) -> bool {
        let Some(next) = next.as_any_mut().and_then(|any| any.downcast_mut::<Self>()) else {
            return false;
        };

        if next.bands.len() != self.bands.len() {
            return false;
        }

        for (index, (band, from)) in self.bands.iter_mut().zip(next.bands.iter()).enumerate() {
            if self.flat[index] && !next.flat[index] {
                band[0].reset();
                band[1].reset();
            }

            band[0].take_coefficients(&from[0]);
            band[1].take_coefficients(&from[1]);
            self.flat[index] = next.flat[index];
        }

        self.live.clone_from(&next.live);
        self.base.clone_from(&next.base);

        true
    }

    fn as_any_mut(&mut self) -> Option<&mut dyn std::any::Any> {
        Some(self)
    }

    fn automation_reset(&mut self) {
        for index in 0..self.base.len() {
            if self.live[index] != self.base[index] {
                self.set_band(index, self.base[index]);
            }
        }
    }

    fn automate(&mut self, param: AutomationParam, value: f32) {
        let (index, gain) = match param {
            AutomationParam::BandGainDb { band } => (band as usize, true),
            AutomationParam::BandHz { band } => (band as usize, false),
            _ => return,
        };
        let Some(mut band) = self.live.get(index).copied() else {
            return;
        };

        if gain && !band.shape.is_cut() {
            band.gain_db = value.clamp(-24.0, 24.0);
        } else if !gain {
            band.hz = value.clamp(20.0, 20_000.0);
        }

        if band != self.live[index] {
            self.set_band(index, band);
        }
    }
}

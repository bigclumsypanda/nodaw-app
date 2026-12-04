use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::dsp::gain_from_db;
use crate::plan::AutomationParam;
use crate::traits::Effect;

pub const COMPRESSOR: &str = "compressor";

const MAKEUP_GLIDE_MS: f32 = 5.0;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct CompressorParams {
    pub threshold_db: f32,
    pub ratio: f32,
    pub attack_ms: f32,
    pub release_ms: f32,
    pub knee_db: f32,
    pub makeup_db: f32,
    pub mix: f32,
    #[serde(default)]
    pub sidechain: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub metered: Option<bool>,
}

impl Default for CompressorParams {
    fn default() -> Self {
        Self {
            threshold_db: -18.0,
            ratio: 3.0,
            attack_ms: 8.0,
            release_ms: 120.0,
            knee_db: 6.0,
            makeup_db: 0.0,
            mix: 1.0,
            sidechain: None,
            metered: None,
        }
    }
}

pub(crate) struct CompressorEffect {
    threshold_db: f32,
    ratio_scale: f32,
    knee_db: f32,
    attack_coeff: f32,
    release_coeff: f32,
    makeup: f32,
    makeup_target: f32,
    makeup_coeff: f32,
    mix: f32,
    envelope_db: f32,
    peak_reduction_db: f32,
    metered: bool,
    sidechain: Option<String>,
    base: (f32, f32, f32),
}

impl CompressorEffect {
    pub(crate) fn new(params: &CompressorParams, sample_rate: f32) -> Result<Self, String> {
        if !(-60.0..=0.0).contains(&params.threshold_db) || !params.threshold_db.is_finite() {
            return Err("compressor.thresholdDb must be within -60..0".into());
        }

        if !(1.0..=20.0).contains(&params.ratio) || !params.ratio.is_finite() {
            return Err("compressor.ratio must be within 1..20".into());
        }

        if !(0.1..=200.0).contains(&params.attack_ms) || !params.attack_ms.is_finite() {
            return Err("compressor.attackMs must be within 0.1..200".into());
        }

        if !(5.0..=2_000.0).contains(&params.release_ms) || !params.release_ms.is_finite() {
            return Err("compressor.releaseMs must be within 5..2000".into());
        }

        if !(0.0..=24.0).contains(&params.knee_db) || !params.knee_db.is_finite() {
            return Err("compressor.kneeDb must be within 0..24".into());
        }

        if !(-24.0..=24.0).contains(&params.makeup_db) || !params.makeup_db.is_finite() {
            return Err("compressor.makeupDb must be within -24..24".into());
        }

        if !(0.0..=1.0).contains(&params.mix) || !params.mix.is_finite() {
            return Err("compressor.mix must be within 0..1".into());
        }

        Ok(Self {
            threshold_db: params.threshold_db,
            ratio_scale: 1.0 - 1.0 / params.ratio,
            knee_db: params.knee_db,
            attack_coeff: smoothing(params.attack_ms, sample_rate),
            release_coeff: smoothing(params.release_ms, sample_rate),
            makeup: gain_from_db(params.makeup_db),
            makeup_target: gain_from_db(params.makeup_db),
            makeup_coeff: smoothing(MAKEUP_GLIDE_MS, sample_rate),
            mix: params.mix,
            envelope_db: -90.0,
            peak_reduction_db: 0.0,
            metered: params.metered == Some(true),
            sidechain: params.sidechain.clone(),
            base: (params.threshold_db, 1.0 - 1.0 / params.ratio, params.mix),
        })
    }

    #[inline(always)]
    fn gain(&mut self, left: f32, right: f32) -> f32 {
        let peak = left.abs().max(right.abs()).max(1.0e-6);
        let level_db = 20.0 * libm::log10f(peak);
        let coeff = if level_db > self.envelope_db {
            self.attack_coeff
        } else {
            self.release_coeff
        };

        self.envelope_db += (level_db - self.envelope_db) * coeff;
        self.makeup += (self.makeup_target - self.makeup) * self.makeup_coeff;

        let over = self.envelope_db - self.threshold_db;

        if over <= -self.knee_db * 0.5 {
            return self.makeup;
        }

        let reduction_db = if over >= self.knee_db * 0.5 {
            over * self.ratio_scale
        } else {
            let knee_position = over + self.knee_db * 0.5;

            knee_position * knee_position * self.ratio_scale / (2.0 * self.knee_db.max(1.0e-3))
        };

        self.peak_reduction_db = self.peak_reduction_db.max(reduction_db);

        self.makeup * libm::exp2f(-reduction_db / 6.020_6)
    }
}

impl Effect for CompressorEffect {
    fn render(&mut self, input: &[f32], output: &mut [f32], frames: usize, sample_rate: f32) {
        self.render_with_sidechain(input, output, frames, sample_rate, None);
    }

    fn sidechain_source(&self) -> Option<&str> {
        self.sidechain.as_deref()
    }

    fn render_with_sidechain(
        &mut self,
        input: &[f32],
        output: &mut [f32],
        frames: usize,
        _sample_rate: f32,
        sidechain: Option<&[f32]>,
    ) {
        let detector = sidechain.unwrap_or(input);

        for index in 0..frames {
            let dry_left = input[index * 2];
            let dry_right = input[index * 2 + 1];
            let gain = self.gain(detector[index * 2], detector[index * 2 + 1]);

            output[index * 2] = dry_left * (1.0 - self.mix) + dry_left * gain * self.mix;
            output[index * 2 + 1] = dry_right * (1.0 - self.mix) + dry_right * gain * self.mix;
        }
    }

    fn reset(&mut self) {
        self.envelope_db = -90.0;
        self.peak_reduction_db = 0.0;
        self.makeup = self.makeup_target;
    }

    fn take_gain_reduction_db(&mut self) -> f32 {
        let reduction = std::mem::take(&mut self.peak_reduction_db);

        if self.metered {
            reduction
        } else {
            0.0
        }
    }

    fn adopt(&mut self, next: &mut dyn Effect) -> bool {
        let Some(next) = next.as_any_mut().and_then(|any| any.downcast_mut::<Self>()) else {
            return false;
        };

        self.threshold_db = next.threshold_db;
        self.ratio_scale = next.ratio_scale;
        self.knee_db = next.knee_db;
        self.attack_coeff = next.attack_coeff;
        self.release_coeff = next.release_coeff;
        self.makeup_target = next.makeup_target;
        self.mix = next.mix;
        self.base = next.base;

        true
    }

    fn take_state(&mut self, playing: &mut dyn Effect) -> bool {
        let Some(playing) = playing
            .as_any_mut()
            .and_then(|any| any.downcast_mut::<Self>())
        else {
            return false;
        };

        self.envelope_db = playing.envelope_db;
        self.makeup = playing.makeup;

        true
    }

    fn as_any_mut(&mut self) -> Option<&mut dyn std::any::Any> {
        Some(self)
    }

    fn automation_reset(&mut self) {
        (self.threshold_db, self.ratio_scale, self.mix) = self.base;
    }

    fn automate(&mut self, param: AutomationParam, value: f32) {
        match param {
            AutomationParam::ThresholdDb => self.threshold_db = value.clamp(-60.0, 0.0),
            AutomationParam::Ratio => self.ratio_scale = 1.0 - 1.0 / value.clamp(1.0, 20.0),
            AutomationParam::Mix => self.mix = value.clamp(0.0, 1.0),
            _ => {}
        }
    }
}

fn smoothing(milliseconds: f32, sample_rate: f32) -> f32 {
    1.0 - libm::expf(-1.0 / (milliseconds * 0.001 * sample_rate))
}

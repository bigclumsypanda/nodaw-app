use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::dsp::{flush_denormal, gain_from_db};
use crate::plan::AutomationParam;
use crate::traits::Effect;

pub const SATURATION: &str = "saturation";

const TONE_PIVOT_HZ: f32 = 700.0;
const TONE_RANGE_DB: f32 = 3.0;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct SaturationParams {
    pub drive_db: f32,
    pub tone: f32,
    pub mix: f32,
}

impl Default for SaturationParams {
    fn default() -> Self {
        Self {
            drive_db: 6.0,
            tone: 0.0,
            mix: 1.0,
        }
    }
}

pub(crate) struct SaturationEffect {
    drive: f32,
    driven: bool,
    low_gain: f32,
    high_gain: f32,
    tilt_coeff: f32,
    tilt_left: f32,
    tilt_right: f32,
    mix: f32,
    base: (f32, f32),
}

impl SaturationEffect {
    pub(crate) fn new(params: &SaturationParams, sample_rate: f32) -> Result<Self, String> {
        if !(0.0..=24.0).contains(&params.drive_db) || !params.drive_db.is_finite() {
            return Err("saturation.driveDb must be within 0..24".into());
        }

        if !(-1.0..=1.0).contains(&params.tone) || !params.tone.is_finite() {
            return Err("saturation.tone must be within -1..1".into());
        }

        if !(0.0..=1.0).contains(&params.mix) || !params.mix.is_finite() {
            return Err("saturation.mix must be within 0..1".into());
        }

        let tilt_db = params.tone * TONE_RANGE_DB;

        Ok(Self {
            drive: gain_from_db(params.drive_db),
            driven: params.drive_db > 0.0,
            low_gain: gain_from_db(-tilt_db),
            high_gain: gain_from_db(tilt_db),
            tilt_coeff: 1.0 - libm::expf(-core::f32::consts::TAU * TONE_PIVOT_HZ / sample_rate),
            tilt_left: 0.0,
            tilt_right: 0.0,
            mix: params.mix,
            base: (params.drive_db, params.mix),
        })
    }

    #[inline(always)]
    fn curve(u: f32) -> f32 {
        u / libm::sqrtf(1.0 + u * u)
    }
}

impl Effect for SaturationEffect {
    fn render(&mut self, input: &[f32], output: &mut [f32], frames: usize, _sample_rate: f32) {
        for index in 0..frames {
            let dry_left = input[index * 2];
            let dry_right = input[index * 2 + 1];

            let (shaped_left, shaped_right) = if self.driven {
                (
                    Self::curve(dry_left * self.drive) / self.drive,
                    Self::curve(dry_right * self.drive) / self.drive,
                )
            } else {
                (dry_left, dry_right)
            };

            self.tilt_left += self.tilt_coeff * (shaped_left - self.tilt_left);
            self.tilt_right += self.tilt_coeff * (shaped_right - self.tilt_right);

            let low_left = flush_denormal(self.tilt_left);
            let low_right = flush_denormal(self.tilt_right);
            let toned_left = shaped_left
                + (self.low_gain - 1.0) * low_left
                + (self.high_gain - 1.0) * (shaped_left - low_left);
            let toned_right = shaped_right
                + (self.low_gain - 1.0) * low_right
                + (self.high_gain - 1.0) * (shaped_right - low_right);

            output[index * 2] = dry_left + (toned_left - dry_left) * self.mix;
            output[index * 2 + 1] = dry_right + (toned_right - dry_right) * self.mix;
        }
    }

    fn reset(&mut self) {
        self.tilt_left = 0.0;
        self.tilt_right = 0.0;
    }

    fn automation_reset(&mut self) {
        let (drive_db, mix) = self.base;

        self.automate(AutomationParam::DriveDb, drive_db);
        self.mix = mix;
    }

    fn automate(&mut self, param: AutomationParam, value: f32) {
        match param {
            AutomationParam::DriveDb => {
                let drive_db = value.clamp(0.0, 24.0);

                self.drive = gain_from_db(drive_db);
                self.driven = drive_db > 0.0;
            }
            AutomationParam::Mix => self.mix = value.clamp(0.0, 1.0),
            _ => {}
        }
    }
}

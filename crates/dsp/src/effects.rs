use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::dsp::{DelayLine, Svf};
use crate::plan::validate::MAX_DELAY_FRAMES;
use crate::plan::InsertPlan;
use crate::traits::{Effect, EffectFactory};

pub const TEST_FILTER: &str = "testFilter";
pub const TEST_DELAY: &str = "testDelay";

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct FilterEffectParams {
    pub cutoff_hz: f32,
    pub resonance: f32,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct DelayEffectParams {
    pub frames: u32,
    pub mix: f32,
    pub feedback: f32,
}

pub fn test_filter_plan(cutoff_hz: f32, resonance: f32) -> InsertPlan {
    InsertPlan {
        kind: TEST_FILTER.into(),
        params: serde_json::to_value(FilterEffectParams {
            cutoff_hz,
            resonance,
        })
        .expect("filter params serialize"),
    }
}

pub fn test_delay_plan(frames: u32, mix: f32, feedback: f32) -> InsertPlan {
    InsertPlan {
        kind: TEST_DELAY.into(),
        params: serde_json::to_value(DelayEffectParams {
            frames,
            mix,
            feedback,
        })
        .expect("delay params serialize"),
    }
}

struct FilterEffect {
    left: Svf,
    right: Svf,
}

impl Effect for FilterEffect {
    fn render(&mut self, input: &[f32], output: &mut [f32], frames: usize, sample_rate: f32) {
        for index in 0..frames {
            output[index * 2] = self.left.next(sample_rate, input[index * 2]);
            output[index * 2 + 1] = self.right.next(sample_rate, input[index * 2 + 1]);
        }
    }

    fn reset(&mut self) {
        self.left.reset();
        self.right.reset();
    }
}

struct DelayEffect {
    left: DelayLine,
    right: DelayLine,
    mix: f32,
    latency: u32,
}

impl Effect for DelayEffect {
    fn render(&mut self, input: &[f32], output: &mut [f32], frames: usize, sample_rate: f32) {
        let _ = sample_rate;

        for index in 0..frames {
            let dry_left = input[index * 2];
            let dry_right = input[index * 2 + 1];
            let wet_left = self.left.write(dry_left);
            let wet_right = self.right.write(dry_right);
            output[index * 2] = dry_left * (1.0 - self.mix) + wet_left * self.mix;
            output[index * 2 + 1] = dry_right * (1.0 - self.mix) + wet_right * self.mix;
        }
    }

    fn reset(&mut self) {
        self.left.reset();
        self.right.reset();
    }

    fn latency_frames(&self) -> u32 {
        self.latency
    }
}

pub struct TestEffectFactory;

impl EffectFactory for TestEffectFactory {
    fn create(&self, plan: &InsertPlan, sample_rate: f32) -> Result<Box<dyn Effect>, String> {
        match plan.kind.as_str() {
            TEST_FILTER => {
                let params: FilterEffectParams = serde_json::from_value(plan.params.clone())
                    .map_err(|error| format!("invalid filter params: {error}"))?;

                if !(20.0..=20_000.0).contains(&params.cutoff_hz) {
                    return Err("filter cutoff must be within 20..20000".into());
                }

                if !(0.05..=10.0).contains(&params.resonance) {
                    return Err("filter resonance must be within 0.05..10".into());
                }

                Ok(Box::new(FilterEffect {
                    left: Svf::new(params.cutoff_hz, params.resonance),
                    right: Svf::new(params.cutoff_hz, params.resonance),
                }))
            }
            TEST_DELAY => {
                let params: DelayEffectParams = serde_json::from_value(plan.params.clone())
                    .map_err(|error| format!("invalid delay params: {error}"))?;

                if params.frames > MAX_DELAY_FRAMES {
                    return Err(format!("delay must be at most {MAX_DELAY_FRAMES} frames"));
                }

                if !(0.0..=1.0).contains(&params.mix) || !params.mix.is_finite() {
                    return Err("delay mix must be within 0..1".into());
                }

                if !(0.0..=0.95).contains(&params.feedback) || !params.feedback.is_finite() {
                    return Err("delay feedback must be within 0..0.95".into());
                }

                let mut left = DelayLine::new(params.frames as usize);
                let mut right = DelayLine::new(params.frames as usize);
                left.set_delay(params.frames as usize);
                right.set_delay(params.frames as usize);
                left.set_feedback(params.feedback);
                right.set_feedback(params.feedback);
                let _ = sample_rate;

                Ok(Box::new(DelayEffect {
                    left,
                    right,
                    mix: params.mix,
                    latency: params.frames,
                }))
            }
            other => Err(format!("unknown insert kind `{other}`")),
        }
    }
}

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::plan::validate::MAX_DELAY_FRAMES;
use crate::plan::AutomationParam;
use crate::traits::Effect;

pub const DELAY: &str = "delay";

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub enum DelaySync {
    #[serde(rename = "1/2")]
    Half,
    #[serde(rename = "1/4")]
    Quarter,
    #[serde(rename = "1/4T")]
    QuarterTriplet,
    #[serde(rename = "1/4D")]
    QuarterDotted,
    #[serde(rename = "1/8")]
    Eighth,
    #[serde(rename = "1/8T")]
    EighthTriplet,
    #[serde(rename = "1/8D")]
    EighthDotted,
    #[serde(rename = "1/16")]
    Sixteenth,
    #[serde(rename = "1/16T")]
    SixteenthTriplet,
    #[serde(rename = "1/16D")]
    SixteenthDotted,
}

impl DelaySync {
    pub fn beats(self) -> f32 {
        match self {
            DelaySync::Half => 2.0,
            DelaySync::Quarter => 1.0,
            DelaySync::QuarterTriplet => 2.0 / 3.0,
            DelaySync::QuarterDotted => 1.5,
            DelaySync::Eighth => 0.5,
            DelaySync::EighthTriplet => 1.0 / 3.0,
            DelaySync::EighthDotted => 0.75,
            DelaySync::Sixteenth => 0.25,
            DelaySync::SixteenthTriplet => 1.0 / 6.0,
            DelaySync::SixteenthDotted => 0.375,
        }
    }

    pub fn frames(self, bpm: f32, sample_rate: f32) -> u32 {
        (self.beats() * 60.0 / bpm * sample_rate).round() as u32
    }
}

fn default_frames() -> u32 {
    24_000
}

fn default_bpm() -> f32 {
    120.0
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct DelayFxParams {
    #[serde(default = "default_frames")]
    pub frames: u32,
    pub feedback: f32,
    pub mix: f32,
    pub damping: f32,
    #[serde(default)]
    pub ping_pong: bool,
    #[serde(default)]
    pub sync: Option<DelaySync>,
    #[serde(default = "default_bpm")]
    pub bpm: f32,
}

impl Default for DelayFxParams {
    fn default() -> Self {
        Self {
            frames: default_frames(),
            feedback: 0.35,
            mix: 0.25,
            damping: 0.3,
            ping_pong: false,
            sync: None,
            bpm: default_bpm(),
        }
    }
}

pub(crate) struct DelayFx {
    left: Vec<f32>,
    right: Vec<f32>,
    index: usize,
    damp_left: f32,
    damp_right: f32,
    feedback: f32,
    damping: f32,
    mix: f32,
    ping_pong: bool,
    base: (f32, f32),
}

impl DelayFx {
    pub(crate) fn new(params: &DelayFxParams, sample_rate: f32) -> Result<Self, String> {
        let length = match params.sync {
            Some(sync) => {
                if !(20.0..=400.0).contains(&params.bpm) || !params.bpm.is_finite() {
                    return Err("delay.bpm must be within 20..400".into());
                }

                let frames = sync.frames(params.bpm, sample_rate);

                if frames == 0 || frames > MAX_DELAY_FRAMES {
                    return Err(format!(
                        "delay.sync resolves to {frames} frames; must be within 1..{MAX_DELAY_FRAMES}"
                    ));
                }

                frames
            }
            None => {
                if params.frames == 0 || params.frames > MAX_DELAY_FRAMES {
                    return Err(format!("delay.frames must be within 1..{MAX_DELAY_FRAMES}"));
                }

                params.frames
            }
        };

        if !(0.0..=0.95).contains(&params.feedback) || !params.feedback.is_finite() {
            return Err("delay.feedback must be within 0..0.95".into());
        }

        if !(0.0..=1.0).contains(&params.mix) || !params.mix.is_finite() {
            return Err("delay.mix must be within 0..1".into());
        }

        if !(0.0..=0.95).contains(&params.damping) || !params.damping.is_finite() {
            return Err("delay.damping must be within 0..0.95".into());
        }

        let length = length as usize;

        Ok(Self {
            left: vec![0.0; length],
            right: vec![0.0; length],
            index: 0,
            damp_left: 0.0,
            damp_right: 0.0,
            feedback: params.feedback,
            damping: params.damping,
            mix: params.mix,
            ping_pong: params.ping_pong,
            base: (params.feedback, params.mix),
        })
    }
}

impl Effect for DelayFx {
    fn render(&mut self, input: &[f32], output: &mut [f32], frames: usize, _sample_rate: f32) {
        for index in 0..frames {
            let dry_left = input[index * 2];
            let dry_right = input[index * 2 + 1];
            let delayed_left = self.left[self.index];
            let delayed_right = self.right[self.index];

            self.damp_left = delayed_left * (1.0 - self.damping) + self.damp_left * self.damping;
            self.damp_right = delayed_right * (1.0 - self.damping) + self.damp_right * self.damping;

            let (feedback_left, feedback_right) = if self.ping_pong {
                (self.damp_right, self.damp_left)
            } else {
                (self.damp_left, self.damp_right)
            };

            self.left[self.index] = dry_left + feedback_left * self.feedback;
            self.right[self.index] = dry_right + feedback_right * self.feedback;
            self.index += 1;

            if self.index >= self.left.len() {
                self.index = 0;
            }

            output[index * 2] = dry_left * (1.0 - self.mix) + delayed_left * self.mix;
            output[index * 2 + 1] = dry_right * (1.0 - self.mix) + delayed_right * self.mix;
        }
    }

    fn reset(&mut self) {
        self.left.fill(0.0);
        self.right.fill(0.0);
        self.index = 0;
        self.damp_left = 0.0;
        self.damp_right = 0.0;
    }

    fn automation_reset(&mut self) {
        (self.feedback, self.mix) = self.base;
    }

    fn automate(&mut self, param: AutomationParam, value: f32) {
        match param {
            AutomationParam::Feedback => self.feedback = value.clamp(0.0, 0.95),
            AutomationParam::Mix => self.mix = value.clamp(0.0, 1.0),
            _ => {}
        }
    }
}

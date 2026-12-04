// Port of NeuralAmpModelerCore: matches its output within float rounding (parity fixtures in `tests/fixtures/nam`).

mod activation;
mod conv;
mod convnet;
mod library;
mod model;
mod rate;
mod recurrent;
#[cfg(test)]
mod tests;
mod wavenet;
mod weights;

use std::sync::Arc;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use ts_rs::TS;

use crate::dsp::gain_from_db;
use crate::plan::INTERNAL_SAMPLE_RATE;
use crate::traits::Effect;
use conv::{Block, CHUNK};
use library::Prototype;
use model::{Loaded, Model};
use rate::RateBridge;

pub use library::{inspect, AmpLibrary, MAX_CAPTURE_BYTES};

pub const AMP: &str = "amp";

const INPUT_CALIBRATION_DBU: f32 = 12.0;
const TARGET_LOUDNESS_DB: f32 = -18.0;
const DC_BLOCKER_HZ: f32 = 5.0;
const MAX_METADATA_DB: f32 = 30.0;
const MAX_DRY_DELAY: usize = 256;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct AmpParams {
    pub path: String,
    pub input_db: f32,
    pub output_db: f32,
    pub calibrate: bool,
    pub size: f32,
    pub mix: f32,
    #[serde(default)]
    pub normalise: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct AmpInfo {
    pub architecture: String,
    pub sample_rate: Option<f64>,
    pub loudness: Option<f32>,
    pub input_level_dbu: Option<f32>,
    pub output_level_dbu: Option<f32>,
    pub gain: Option<f32>,
    pub name: Option<String>,
    pub modeled_by: Option<String>,
    pub gear_type: Option<String>,
    pub gear_make: Option<String>,
    pub gear_model: Option<String>,
    pub tone_type: Option<String>,
    pub inputs: u8,
    pub outputs: u8,
    pub sizes: Vec<f32>,
}

impl AmpInfo {
    fn read(document: &Value, loaded: &Loaded) -> Self {
        let model = &loaded.model;
        let metadata = document.get("metadata");
        let number = |key: &str| {
            metadata
                .and_then(|metadata| metadata.get(key))
                .and_then(Value::as_f64)
                .map(|value| value as f32)
                .filter(|value| value.is_finite())
        };
        let text = |key: &str| {
            metadata
                .and_then(|metadata| metadata.get(key))
                .and_then(Value::as_str)
                .map(|value| value.chars().take(200).collect::<String>())
                .filter(|value| !value.trim().is_empty())
        };

        Self {
            architecture: document
                .get("architecture")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string(),
            sample_rate: loaded.sample_rate,
            loudness: number("loudness"),
            input_level_dbu: number("input_level_dbu"),
            output_level_dbu: number("output_level_dbu"),
            gain: number("gain"),
            name: text("name"),
            modeled_by: text("modeled_by"),
            gear_type: text("gear_type"),
            gear_make: text("gear_make"),
            gear_model: text("gear_model"),
            tone_type: text("tone_type"),
            inputs: model.in_channels() as u8,
            outputs: model.out_channels() as u8,
            sizes: loaded.breakpoints.clone(),
        }
    }
}

pub fn create(params: &AmpParams) -> Result<Box<dyn Effect>, String> {
    for (name, value, range) in [
        ("inputDb", params.input_db, -36.0..=36.0),
        ("outputDb", params.output_db, -36.0..=36.0),
        ("size", params.size, 0.0..=1.0),
        ("mix", params.mix, 0.0..=1.0),
    ] {
        if !value.is_finite() || !range.contains(&value) {
            return Err(format!(
                "amp.{name} must be within {}..{}",
                range.start(),
                range.end()
            ));
        }
    }

    let prototype = AmpLibrary::prototype(&params.path, params.size)?;
    Ok(Box::new(AmpEffect::new(params, prototype)?))
}

#[derive(Clone, Copy, Default)]
struct DcBlocker {
    input: f32,
    output: f32,
}

impl DcBlocker {
    #[inline(always)]
    fn process(&mut self, sample: f32, pole: f32) -> f32 {
        self.output = sample - self.input + pole * self.output;
        self.input = sample;
        self.output
    }
}

struct AmpEffect {
    prototype: Arc<Prototype>,
    model: Model,
    bridge: Option<RateBridge>,
    input: Block,
    output: Block,
    input_gain: f32,
    output_gain: f32,
    mix: f32,
    pole: f32,
    dc: [DcBlocker; 2],
    dry: Vec<f32>,
    dry_position: usize,
    latency: usize,
}

impl AmpEffect {
    fn new(params: &AmpParams, prototype: Arc<Prototype>) -> Result<Self, String> {
        let info = &prototype.info;
        // A capture's level metadata is untrusted: no file moves the gain by more than 30 dB.
        let calibration = match (params.calibrate, info.input_level_dbu) {
            (true, Some(level)) => {
                (INPUT_CALIBRATION_DBU - level).clamp(-MAX_METADATA_DB, MAX_METADATA_DB)
            }
            _ => 0.0,
        };
        let measured = prototype.measured_loudness.filter(|_| params.normalise);
        let normalisation = info.loudness.or(measured).map_or(0.0, |loudness| {
            (TARGET_LOUDNESS_DB - loudness).clamp(-MAX_METADATA_DB, MAX_METADATA_DB)
        });
        let model = prototype.model.clone();
        let bridge = match prototype.sample_rate {
            Some(rate) if rate != f64::from(INTERNAL_SAMPLE_RATE) => Some(RateBridge::new(
                rate,
                model.in_channels(),
                model.out_channels(),
            )?),
            _ => None,
        };
        let latency = bridge
            .as_ref()
            .map_or(0, |bridge| bridge.latency() as usize);

        if latency > MAX_DRY_DELAY {
            return Err("the capture's sample rate needs too much latency".into());
        }

        let mut effect = Self {
            input: Block::new(model.in_channels()),
            output: Block::new(model.out_channels()),
            model,
            bridge,
            input_gain: gain_from_db(params.input_db + calibration),
            output_gain: gain_from_db(params.output_db + normalisation),
            mix: params.mix,
            pole: libm::expf(
                -2.0 * core::f32::consts::PI * DC_BLOCKER_HZ / INTERNAL_SAMPLE_RATE as f32,
            ),
            dc: [DcBlocker::default(); 2],
            dry: vec![0.0; 2 * latency.max(1)],
            dry_position: 0,
            latency,
            prototype,
        };
        effect.settle();
        Ok(effect)
    }

    fn settle(&mut self) {
        let rest = self.prototype.rest;
        let right = usize::from(self.model.out_channels() == 2);

        for (channel, dc) in self.dc.iter_mut().enumerate() {
            *dc = DcBlocker {
                input: self.output_gain * rest[channel.min(right)],
                output: 0.0,
            };
        }

        if let Some(bridge) = self.bridge.as_mut() {
            bridge.reset(&rest);
        }
    }

    fn render_chunk(&mut self, input: &[f32], output: &mut [f32], n: usize) {
        let stereo_in = self.input.rows() == 2;

        for frame in 0..n {
            let (left, right) = (input[2 * frame], input[2 * frame + 1]);

            if stereo_in {
                self.input.row_mut(0)[frame] = self.input_gain * left;
                self.input.row_mut(1)[frame] = self.input_gain * right;
            } else {
                self.input.row_mut(0)[frame] = 0.5 * self.input_gain * (left + right);
            }
        }

        let wet: &Block = match self.bridge.as_mut() {
            Some(bridge) => {
                bridge.process(&mut self.model, &self.input, &mut self.output, n);
                &self.output
            }
            None => {
                self.model.process(&self.input, n);
                self.model.output()
            }
        };
        let right_row = usize::from(wet.rows() == 2);

        for frame in 0..n {
            let (dry_left, dry_right) = if self.latency == 0 {
                (input[2 * frame], input[2 * frame + 1])
            } else {
                let slot = 2 * self.dry_position;
                let delayed = (self.dry[slot], self.dry[slot + 1]);
                self.dry[slot] = input[2 * frame];
                self.dry[slot + 1] = input[2 * frame + 1];
                self.dry_position = (self.dry_position + 1) % self.latency;
                delayed
            };
            let left = self.dc[0].process(self.output_gain * wet.row(0)[frame], self.pole);
            let right = self.dc[1].process(self.output_gain * wet.row(right_row)[frame], self.pole);
            output[2 * frame] = self.mix * left + (1.0 - self.mix) * dry_left;
            output[2 * frame + 1] = self.mix * right + (1.0 - self.mix) * dry_right;
        }
    }
}

impl Effect for AmpEffect {
    fn render(&mut self, input: &[f32], output: &mut [f32], frames: usize, _sample_rate: f32) {
        let mut start = 0;

        while start < frames {
            let n = (frames - start).min(CHUNK);
            self.render_chunk(
                &input[2 * start..2 * (start + n)],
                &mut output[2 * start..2 * (start + n)],
                n,
            );
            start += n;
        }
    }

    fn reset(&mut self) {
        self.model.copy_state_from(&self.prototype.model);
        self.settle();
        self.dry.fill(0.0);
        self.dry_position = 0;
    }

    fn latency_frames(&self) -> u32 {
        self.latency as u32
    }
}

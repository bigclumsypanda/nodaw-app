use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::dsp::gain_from_db;
use crate::plan::AutomationParam;
use crate::traits::Effect;

pub const GATE: &str = "gate";

const HYSTERESIS_DB: f32 = 4.0;
const GATE_LOWEST_DB: f32 = -70.0;
const GATE_SPAN_DB: f32 = 35.0;
const GATE_FLOOR_DB: f32 = -80.0;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct GateParams {
    pub threshold_db: f32,
    pub range_db: f32,
    pub attack_ms: f32,
    pub hold_ms: f32,
    pub release_ms: f32,
    #[serde(default)]
    #[ts(optional)]
    pub sidechain: Option<String>,
}

impl Default for GateParams {
    fn default() -> Self {
        Self {
            threshold_db: -50.0,
            range_db: -80.0,
            attack_ms: 0.5,
            hold_ms: 40.0,
            release_ms: 120.0,
            sidechain: None,
        }
    }
}

pub(crate) struct GateEffect {
    open_level: f32,
    close_level: f32,
    floor: f32,
    attack: f32,
    release: f32,
    hold_frames: u32,
    held: u32,
    open: bool,
    gain: f32,
    sidechain: Option<String>,
    base: (f32, f32, f32),
}

fn coefficient(milliseconds: f32, sample_rate: f32) -> f32 {
    1.0 - libm::expf(-1.0 / (milliseconds.max(0.01) * 0.001 * sample_rate))
}

impl GateEffect {
    pub(crate) fn new(params: &GateParams, sample_rate: f32) -> Result<Self, String> {
        let checks = [
            ("thresholdDb", params.threshold_db, -90.0, 0.0),
            ("rangeDb", params.range_db, -90.0, 0.0),
            ("attackMs", params.attack_ms, 0.05, 50.0),
            ("holdMs", params.hold_ms, 0.0, 500.0),
            ("releaseMs", params.release_ms, 5.0, 2_000.0),
        ];

        for (name, value, low, high) in checks {
            if !value.is_finite() || value < low || value > high {
                return Err(format!("gate.{name} must be within {low}..{high}"));
            }
        }

        Ok(Self {
            open_level: gain_from_db(params.threshold_db),
            close_level: gain_from_db(params.threshold_db - HYSTERESIS_DB),
            floor: gain_from_db(params.range_db),
            attack: coefficient(params.attack_ms, sample_rate),
            release: coefficient(params.release_ms, sample_rate),
            hold_frames: (params.hold_ms * 0.001 * sample_rate) as u32,
            held: 0,
            open: false,
            gain: gain_from_db(params.range_db),
            sidechain: params.sidechain.clone(),
            base: (
                gain_from_db(params.threshold_db),
                gain_from_db(params.threshold_db - HYSTERESIS_DB),
                gain_from_db(params.range_db),
            ),
        })
    }

    fn process(&mut self, input: &[f32], output: &mut [f32], frames: usize, key: Option<&[f32]>) {
        let key = key.unwrap_or(input);

        for index in 0..frames {
            let level = key[index * 2].abs().max(key[index * 2 + 1].abs());

            if level >= self.open_level {
                self.open = true;
                self.held = self.hold_frames;
            } else if level < self.close_level {
                if self.held > 0 {
                    self.held -= 1;
                } else {
                    self.open = false;
                }
            }

            let (target, rate) = if self.open {
                (1.0, self.attack)
            } else {
                (self.floor, self.release)
            };

            self.gain += (target - self.gain) * rate;
            output[index * 2] = input[index * 2] * self.gain;
            output[index * 2 + 1] = input[index * 2 + 1] * self.gain;
        }
    }
}

impl Effect for GateEffect {
    fn render(&mut self, input: &[f32], output: &mut [f32], frames: usize, _sample_rate: f32) {
        self.process(input, output, frames, None);
    }

    fn render_with_sidechain(
        &mut self,
        input: &[f32],
        output: &mut [f32],
        frames: usize,
        _sample_rate: f32,
        sidechain: Option<&[f32]>,
    ) {
        self.process(input, output, frames, sidechain);
    }

    fn sidechain_source(&self) -> Option<&str> {
        self.sidechain.as_deref()
    }

    fn reset(&mut self) {
        self.open = false;
        self.held = 0;
        self.gain = self.floor;
    }

    fn adopt(&mut self, next: &mut dyn Effect) -> bool {
        let Some(next) = next.as_any_mut().and_then(|any| any.downcast_mut::<Self>()) else {
            return false;
        };

        if next.sidechain != self.sidechain {
            return false;
        }

        self.open_level = next.open_level;
        self.close_level = next.close_level;
        self.floor = next.floor;
        self.attack = next.attack;
        self.release = next.release;
        self.hold_frames = next.hold_frames;
        self.base = next.base;

        true
    }

    fn as_any_mut(&mut self) -> Option<&mut dyn std::any::Any> {
        Some(self)
    }

    fn automation_reset(&mut self) {
        (self.open_level, self.close_level, self.floor) = self.base;
    }

    fn automate(&mut self, param: AutomationParam, value: f32) {
        if param == AutomationParam::Amount {
            let amount = value.clamp(0.0, 1.0);
            let threshold = GATE_LOWEST_DB + GATE_SPAN_DB * amount;

            self.open_level = gain_from_db(threshold);
            self.close_level = gain_from_db(threshold - HYSTERESIS_DB);
            self.floor = gain_from_db(GATE_FLOOR_DB * (amount * 4.0).min(1.0));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn render(effect: &mut GateEffect, input: &[f32]) -> Vec<f32> {
        let mut output = vec![0.0; input.len()];

        effect.render(input, &mut output, input.len() / 2, 48_000.0);

        output
    }

    #[test]
    fn quiet_noise_is_gated_and_loud_notes_pass() {
        let mut effect = GateEffect::new(&GateParams::default(), 48_000.0).expect("valid");
        let noise = vec![0.001f32; 9_600];
        let quiet = render(&mut effect, &noise);

        assert!(quiet[9_000].abs() < 1.0e-5, "{}", quiet[9_000]);

        let note = vec![0.5f32; 9_600];
        let loud = render(&mut effect, &note);

        assert!((loud[9_000] - 0.5).abs() < 1.0e-3);
    }

    #[test]
    fn hold_keeps_the_gate_open_over_short_dips() {
        let mut effect = GateEffect::new(&GateParams::default(), 48_000.0).expect("valid");
        let mut signal = vec![0.5f32; 4_800];

        signal.extend(vec![0.0001f32; 960]);

        let output = render(&mut effect, &signal);

        assert!((output[signal.len() - 2] / 0.0001 - 1.0).abs() < 0.01);
    }

    #[test]
    fn a_zero_amount_lane_never_gates_and_a_reset_restores_the_plan() {
        let mut effect = GateEffect::new(&GateParams::default(), 48_000.0).expect("valid");
        let quiet = vec![0.0001f32; 96_000];

        effect.automate(AutomationParam::Amount, 0.0);
        assert!((render(&mut effect, &quiet)[90_000] - 0.0001).abs() < 1.0e-6);

        effect.automation_reset();
        assert!(render(&mut effect, &quiet)[90_000].abs() < 1.0e-5);
    }

    #[test]
    fn zero_range_never_attenuates() {
        let params = GateParams {
            range_db: 0.0,
            ..GateParams::default()
        };
        let mut effect = GateEffect::new(&params, 48_000.0).expect("valid");
        let input = vec![0.0001f32; 2_000];

        assert!(render(&mut effect, &input)
            .iter()
            .all(|value| (value - 0.0001).abs() < 1.0e-9));
    }
}

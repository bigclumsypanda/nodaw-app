use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::dsp::varispeed::catmull_rom;
use crate::traits::Effect;

pub const TAPESTOP: &str = "tapestop";

const MAX_STOP_FRAMES: u64 = 480_000;
const MAX_STOPS: usize = 256;
const RESUME_FRAMES: u64 = 480;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct TapestopParams {
    pub stops: Vec<TapestopStop>,
    pub curve: f32,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct TapestopStop {
    #[ts(type = "number")]
    pub at_frame: u64,
    #[ts(type = "number")]
    pub length_frames: u64,
}

pub(crate) struct TapestopEffect {
    stops: Vec<TapestopStop>,
    curve: f64,
    ring: Vec<f32>,
    ring_frames: u64,
    position: u64,
    next: usize,
}

impl TapestopEffect {
    pub(crate) fn new(params: &TapestopParams) -> Result<Self, String> {
        if params.stops.len() > MAX_STOPS {
            return Err(format!(
                "a tape stop insert plays at most {MAX_STOPS} stops"
            ));
        }

        if !params.curve.is_finite() || !(0.25..=4.0).contains(&params.curve) {
            return Err("tapestop.curve must be within 0.25..4".into());
        }

        if params.stops.iter().any(|stop| {
            stop.length_frames == 0
                || stop.length_frames > MAX_STOP_FRAMES
                || stop.at_frame.checked_add(stop.length_frames).is_none()
        }) {
            return Err("a tape stop lasts from one frame to ten seconds".into());
        }

        if !params
            .stops
            .windows(2)
            .all(|pair| pair[0].at_frame + pair[0].length_frames <= pair[1].at_frame)
        {
            return Err("tape stops must be in timeline order and not overlap".into());
        }

        let longest = params
            .stops
            .iter()
            .map(|stop| stop.length_frames)
            .max()
            .unwrap_or(0);
        let ring_frames = if longest == 0 { 4 } else { longest + 8 };

        Ok(Self {
            stops: params.stops.clone(),
            curve: f64::from(params.curve),
            ring: vec![0.0; ring_frames as usize * 2],
            ring_frames,
            position: 0,
            next: 0,
        })
    }

    fn locate(&mut self, frame: u64) {
        self.position = frame;
        self.next = self
            .stops
            .partition_point(|stop| stop.at_frame <= frame)
            .saturating_sub(1);
        self.settle(frame);
    }

    #[inline]
    fn settle(&mut self, at: u64) {
        while let Some(stop) = self.stops.get(self.next) {
            let over = stop.at_frame + stop.length_frames + RESUME_FRAMES <= at;
            let following = self
                .stops
                .get(self.next + 1)
                .is_some_and(|next| next.at_frame <= at);

            if !over && !following {
                break;
            }

            self.next += 1;
        }
    }

    #[inline(always)]
    fn ring_at(&self, frame: i64, newest: u64, channel: usize) -> f32 {
        if frame < 0 {
            return 0.0;
        }

        let frame = (frame as u64).min(newest);

        self.ring[(frame % self.ring_frames) as usize * 2 + channel]
    }

    fn stopping(&self, start: u64, length: u64, at: u64) -> (f32, f32) {
        let u = (at - start) as f64 / length as f64;
        let remaining = 1.0 - u;
        let speed = libm::pow(remaining, self.curve);
        let travelled =
            length as f64 * (1.0 - libm::pow(remaining, self.curve + 1.0)) / (self.curve + 1.0);
        let read = start as f64 + travelled;
        let index = read as i64;
        let fraction = (read - index as f64) as f32;
        let level = speed as f32;
        let sample = |channel: usize| {
            catmull_rom(
                self.ring_at(index - 1, at, channel),
                self.ring_at(index, at, channel),
                self.ring_at(index + 1, at, channel),
                self.ring_at(index + 2, at, channel),
                fraction,
            ) * level
        };

        (sample(0), sample(1))
    }
}

impl Effect for TapestopEffect {
    fn render(&mut self, input: &[f32], output: &mut [f32], frames: usize, _sample_rate: f32) {
        for index in 0..frames {
            let at = self.position;
            let slot = (at % self.ring_frames) as usize * 2;

            self.ring[slot] = input[index * 2];
            self.ring[slot + 1] = input[index * 2 + 1];

            self.settle(at);

            let (left, right) = match self.stops.get(self.next) {
                Some(stop) if at >= stop.at_frame && at < stop.at_frame + stop.length_frames => {
                    self.stopping(stop.at_frame, stop.length_frames, at)
                }
                Some(stop) if at >= stop.at_frame + stop.length_frames => {
                    let fade =
                        (at - stop.at_frame - stop.length_frames) as f32 / RESUME_FRAMES as f32;

                    (input[index * 2] * fade, input[index * 2 + 1] * fade)
                }
                _ => (input[index * 2], input[index * 2 + 1]),
            };

            output[index * 2] = left;
            output[index * 2 + 1] = right;
            self.position += 1;
        }
    }

    fn reset(&mut self) {
        self.ring.fill(0.0);
        self.locate(0);
    }

    fn seek(&mut self, frame: u64) {
        self.ring.fill(0.0);
        self.locate(frame);
    }

    fn enter(&mut self, frame: u64) {
        self.locate(frame);
    }

    fn wrap(&mut self, frame: u64) {
        self.locate(frame);
    }

    fn adopt(&mut self, next: &mut dyn Effect) -> bool {
        let Some(next) = next.as_any_mut().and_then(|any| any.downcast_mut::<Self>()) else {
            return false;
        };

        if next.ring_frames != self.ring_frames {
            return false;
        }

        std::mem::swap(&mut self.stops, &mut next.stops);
        self.curve = next.curve;
        self.locate(self.position);

        true
    }

    fn as_any_mut(&mut self) -> Option<&mut dyn std::any::Any> {
        Some(self)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn effect(stops: &[(u64, u64)]) -> TapestopEffect {
        let stops = stops
            .iter()
            .map(|&(at_frame, length_frames)| TapestopStop {
                at_frame,
                length_frames,
            })
            .collect();

        TapestopEffect::new(&TapestopParams { stops, curve: 1.5 }).unwrap()
    }

    fn sine(frames: usize) -> Vec<f32> {
        (0..frames)
            .flat_map(|frame| {
                let value = libm::sinf(frame as f32 * 0.03) * 0.7;

                [value, value]
            })
            .collect()
    }

    fn render(effect: &mut TapestopEffect, input: &[f32], block: usize) -> Vec<f32> {
        let mut output = vec![0.0; input.len()];
        let frames = input.len() / 2;

        for start in (0..frames).step_by(block) {
            let count = block.min(frames - start);

            effect.render(
                &input[start * 2..(start + count) * 2],
                &mut output[start * 2..(start + count) * 2],
                count,
                48_000.0,
            );
        }

        output
    }

    #[test]
    fn the_track_passes_until_the_stop_slows_to_rest_and_comes_back_after_it() {
        let input = sine(20_000);
        let output = render(&mut effect(&[(5_000, 9_600)]), &input, 256);

        assert_eq!(output[..10_000], input[..10_000]);
        assert!(output[2 * 14_500..2 * 14_600]
            .iter()
            .all(|sample| sample.abs() < 0.01));
        assert_eq!(output[2 * 15_200..], input[2 * 15_200..]);

        let left: Vec<f32> = output.iter().step_by(2).copied().collect();
        let steps = left
            .windows(2)
            .map(|pair| (pair[1] - pair[0]).abs())
            .fold(0.0f32, f32::max);

        assert!(steps < 0.05, "largest jump {steps}");
    }

    #[test]
    fn a_stop_does_not_depend_on_the_block_size() {
        let input = sine(16_000);
        let whole = render(&mut effect(&[(3_000, 6_000)]), &input, 16_000);

        for block in [1, 63, 512] {
            assert_eq!(render(&mut effect(&[(3_000, 6_000)]), &input, block), whole);
        }
    }

    #[test]
    fn overlapping_or_endless_stops_are_refused() {
        let params = |stops: Vec<TapestopStop>| {
            TapestopEffect::new(&TapestopParams { stops, curve: 1.0 }).is_err()
        };

        assert!(params(vec![
            TapestopStop {
                at_frame: 0,
                length_frames: 100
            },
            TapestopStop {
                at_frame: 50,
                length_frames: 100
            }
        ]));
        assert!(params(vec![TapestopStop {
            at_frame: 0,
            length_frames: MAX_STOP_FRAMES + 1
        }]));
    }

    #[test]
    fn a_stop_right_after_another_takes_over_from_its_resume_fade() {
        let input = sine(12_000);
        let stops = [(1_000, 2_000), (3_000, 2_000), (5_000, 200)];
        let output = render(&mut effect(&stops), &input, 128);

        for frame in 3_005..3_040 {
            assert!(
                (output[frame * 2] - input[frame * 2]).abs() < 0.05,
                "frame {frame}"
            );
        }

        assert!((output[5_002 * 2] - input[5_002 * 2]).abs() < 0.05);

        let mut sought = effect(&stops);

        sought.seek(3_010);
        assert_eq!(sought.next, 1);
    }
}

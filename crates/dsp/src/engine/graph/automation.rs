use super::{EngineInner, EngineLane};
use crate::engine::track::{EngineBus, EngineInsert, EngineMaster, EngineTrack};
use crate::plan::{AutomationShape, AutomationTarget};

pub(crate) fn restore_lane_targets(
    tracks: &mut [EngineTrack],
    buses: &mut [EngineBus],
    master: &mut EngineMaster,
    lanes: &[EngineLane],
) {
    let track_count = tracks.len();
    let bus_count = buses.len();

    for lane in lanes {
        let owner = lane.track as usize;

        if owner >= track_count {
            let inserts: &mut [EngineInsert] = if owner - track_count < bus_count {
                &mut buses[owner - track_count].inserts
            } else {
                &mut master.inserts
            };

            if let AutomationTarget::Insert { slot, .. } = lane.target {
                if let Some(insert) = inserts.get_mut(slot as usize) {
                    insert.automation_reset();
                }
            }

            continue;
        }

        let track = &mut tracks[owner];

        match lane.target {
            AutomationTarget::Insert { slot, .. } => {
                if let Some(insert) = track.inserts.get_mut(slot as usize) {
                    insert.automation_reset();
                }
            }
            AutomationTarget::SendDb { slot } => {
                if let (Some((_, send)), Some(gain)) = (
                    track.sends.get_mut(slot as usize),
                    track.send_gains.get(slot as usize),
                ) {
                    send.set_target(*gain, crate::engine::track::PARAM_RAMP_FRAMES);
                }
            }
            _ => {}
        }
    }
}

impl EngineInner {
    pub(super) fn evaluate_automation(&mut self, frames: usize, block: usize, start: u64) {
        let track_count = self.tracks.len();

        // NaN marks "no lane": gain automation is a dB value and may be negative.
        for auto in &mut self.scratch.auto_gain[..track_count * block] {
            *auto = f32::NAN;
        }

        for auto in &mut self.scratch.auto_pan[..track_count * block] {
            *auto = f32::NAN;
        }

        for track in &mut self.tracks {
            for curve in &mut track.param_curves {
                curve.clear();
                curve.resize(frames, f32::NAN);
            }
        }

        for lane in &mut self.automation {
            let track = lane.track as usize;

            if track >= track_count
                || matches!(
                    lane.target,
                    AutomationTarget::Insert { .. } | AutomationTarget::SendDb { .. }
                )
            {
                for index in 0..frames {
                    let value = evaluate_lane(lane, start + index as u64).unwrap_or(f32::NAN);

                    lane.values[index] = value;
                }

                continue;
            }

            for index in 0..frames {
                let Some(value) = evaluate_lane(lane, start + index as u64) else {
                    continue;
                };

                match lane.target {
                    AutomationTarget::GainDb => {
                        self.scratch.auto_gain[track * block + index] = value;
                    }
                    AutomationTarget::Pan => {
                        self.scratch.auto_pan[track * block + index] = value;
                    }
                    AutomationTarget::FilterCutoffHz => {
                        self.tracks[track].param_curves[crate::traits::ParamId::CutoffHz.index()]
                            [index] = value;
                    }
                    AutomationTarget::Insert { .. } | AutomationTarget::SendDb { .. } => {}
                }
            }
        }

        for track in &mut self.tracks {
            for param in crate::traits::ParamId::ALL {
                let curve = &track.param_curves[param.index()];
                let has_values = curve.iter().any(|value| value.is_finite());

                if has_values {
                    let EngineTrack {
                        instrument,
                        param_curves,
                        ..
                    } = track;

                    instrument.set_param_curve(param, &param_curves[param.index()]);
                } else {
                    track.instrument.set_param_curve(param, &[]);
                }
            }
        }
    }
}

pub fn evaluate_lane(lane: &mut EngineLane, frame: u64) -> Option<f32> {
    while lane.cursor + 1 < lane.points.len() && lane.points[lane.cursor + 1].frame <= frame {
        lane.cursor += 1;
    }

    let point = lane.points.get(lane.cursor)?;

    if frame < point.frame {
        return None;
    }

    let next = lane.points.get(lane.cursor + 1);

    Some(match next {
        None => point.value,
        Some(next) => {
            if next.frame <= point.frame || frame >= next.frame {
                next.value
            } else {
                let span = (next.frame - point.frame) as f32;
                let position = (frame - point.frame) as f32 / span;

                match point.shape {
                    AutomationShape::Linear => point.value + (next.value - point.value) * position,
                    AutomationShape::Exp => {
                        let low = point.value.max(1.0e-6);
                        let high = next.value.max(1.0e-6);

                        low * libm::powf(high / low, position)
                    }
                }
            }
        }
    })
}

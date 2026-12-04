use std::collections::BTreeMap;

use super::{graph, plan_track_index, EngineError, EngineLane};
use crate::plan::{AutomationLane, LaneScope, RenderPlan};

#[derive(Clone, Debug, Default)]
pub struct LaneOwners {
    tracks: BTreeMap<String, u16>,
    buses: BTreeMap<String, u16>,
    master: u16,
}

impl LaneOwners {
    pub fn master(&self) -> u16 {
        self.master
    }

    pub fn bus(&self, position: usize) -> u16 {
        (self.tracks.len() + position) as u16
    }
}

pub fn plan_lane_owners(plan: &RenderPlan) -> LaneOwners {
    let tracks = plan_track_index(plan);
    let buses = plan
        .buses
        .iter()
        .enumerate()
        .map(|(position, bus)| (bus.id.clone(), (tracks.len() + position) as u16))
        .collect();

    LaneOwners {
        master: (plan.tracks.len() + plan.buses.len()) as u16,
        tracks,
        buses,
    }
}

pub(crate) fn resolve_lane_list(
    owners: &LaneOwners,
    lanes: &[AutomationLane],
) -> Result<Vec<EngineLane>, EngineError> {
    let mut resolved = Vec::with_capacity(lanes.len());

    for lane in lanes {
        let track = match lane.scope {
            None => owners.tracks.get(lane.track.as_str()).copied(),
            Some(LaneScope::Bus) => owners.buses.get(lane.track.as_str()).copied(),
            Some(LaneScope::Master) => Some(owners.master),
        }
        .ok_or_else(|| EngineError::UnknownTrack(lane.track.clone()))?;
        resolved.push(EngineLane {
            track,
            target: lane.target,
            points: lane.points.clone(),
            cursor: 0,
            values: vec![f32::NAN; graph::INTERNAL_BLOCK_FRAMES],
        });
    }

    Ok(resolved)
}

use std::collections::BTreeMap;

use super::{
    inserts, resolve_event_list, resolve_lane_list, EngineError, EngineEvent, EngineLane,
    LaneOwners,
};
use crate::plan::{AutomationLane, PlanEvent};

pub struct PreparedDiff {
    pub(crate) kind: PreparedDiffKind,
}

impl PreparedDiff {
    pub fn track_params(
        index: u16,
        gain_db: Option<f32>,
        pan: Option<f32>,
        mute: Option<bool>,
        solo: Option<bool>,
    ) -> Self {
        Self {
            kind: PreparedDiffKind::TrackParams {
                index,
                gain_db,
                pan,
                mute,
                solo,
            },
        }
    }

    pub fn events(
        track_index: &BTreeMap<String, u16>,
        events: &[PlanEvent],
    ) -> Result<Self, EngineError> {
        Ok(Self {
            kind: PreparedDiffKind::Events(resolve_event_list(track_index, events)?),
        })
    }

    pub fn events_range(
        track_index: &BTreeMap<String, u16>,
        from_frame: u64,
        to_frame: u64,
        events: &[PlanEvent],
    ) -> Result<Self, EngineError> {
        Ok(Self {
            kind: PreparedDiffKind::EventsRange {
                from_frame,
                to_frame,
                events: resolve_event_list(track_index, events)?,
            },
        })
    }

    pub fn timeline(duration_frames: u64) -> Self {
        Self {
            kind: PreparedDiffKind::Timeline { duration_frames },
        }
    }

    pub fn inserts(prepared: Vec<inserts::PreparedInsert>) -> Self {
        Self {
            kind: PreparedDiffKind::Inserts(prepared),
        }
    }

    pub fn automation(owners: &LaneOwners, lanes: &[AutomationLane]) -> Result<Self, EngineError> {
        Ok(Self {
            kind: PreparedDiffKind::Automation(resolve_lane_list(owners, lanes)?),
        })
    }
}

pub(crate) enum PreparedDiffKind {
    TrackParams {
        index: u16,
        gain_db: Option<f32>,
        pan: Option<f32>,
        mute: Option<bool>,
        solo: Option<bool>,
    },
    Events(Vec<EngineEvent>),
    EventsRange {
        from_frame: u64,
        to_frame: u64,
        events: Vec<EngineEvent>,
    },
    Timeline {
        duration_frames: u64,
    },
    Automation(Vec<EngineLane>),
    Inserts(Vec<inserts::PreparedInsert>),
}

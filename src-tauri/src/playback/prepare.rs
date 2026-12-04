use std::collections::BTreeMap;
use std::sync::Arc;

use nodaw_dsp::engine::{
    chase_events, inserts, plan_lane_owners, plan_track_index, Engine, PreparedDiff,
};
use nodaw_dsp::plan::{PlanDiff, PlanEvent, RenderPlan, TempoMap};

use super::control::{Control, EngineUpdate, PlaybackService};

impl PlaybackService {
    pub(super) fn apply_snapshot(control: &mut Control, snapshot: &SnapshotUpdate) {
        if let SnapshotUpdate::Replaced(new_plan) = snapshot {
            control.plan = Some(Arc::clone(new_plan));
            control.track_index = plan_track_index(new_plan);

            return;
        }

        let Some(plan) = control.plan.as_mut() else {
            return;
        };
        let target = Arc::make_mut(plan);

        match snapshot {
            SnapshotUpdate::Replaced(_) => {}
            SnapshotUpdate::Inserts(updates) => inserts::write_params(target, updates),
            SnapshotUpdate::Events(events) => target.events = events.clone(),
            SnapshotUpdate::EventsRange {
                from_frame,
                to_frame,
                events,
            } => {
                let start = target
                    .events
                    .partition_point(|event| event.frame < *from_frame);
                let end = target
                    .events
                    .partition_point(|event| event.frame < *to_frame);

                target.events.splice(start..end, events.clone());
            }
            SnapshotUpdate::Timeline {
                duration_frames,
                tempo_map,
            } => {
                target.duration_frames = *duration_frames;
                target.tempo_map = tempo_map.clone();
            }
            SnapshotUpdate::Automation(lanes) => target.automation = lanes.clone(),
            SnapshotUpdate::TrackParams {
                index,
                gain_db,
                pan,
                mute,
                solo,
            } => {
                if let Some(track) = target.tracks.get_mut(*index as usize) {
                    if let Some(gain_db) = gain_db {
                        track.gain_db = *gain_db;
                    }

                    if let Some(pan) = pan {
                        track.pan = *pan;
                    }

                    if let Some(mute) = mute {
                        track.mute = *mute;
                    }

                    if let Some(solo) = solo {
                        track.solo = *solo;
                    }
                }
            }
        }
    }

    pub(super) fn prepare_one(
        &self,
        diff: &PlanDiff,
        track_index: &BTreeMap<String, u16>,
        position: u64,
        current: &RenderPlan,
    ) -> Result<PreparedUpdate, String> {
        match diff {
            PlanDiff::ReplacePlan { plan } => self.prepare_replacement((**plan).clone(), position),
            PlanDiff::SetInsertParams { updates } => {
                let factories = self.engine_factories();

                match inserts::prepare_insert_updates(current, updates, factories.effects.as_ref())
                {
                    Ok(prepared) => Ok(PreparedUpdate {
                        snapshot: SnapshotUpdate::Inserts(updates.clone()),
                        update: EngineUpdate::Diff(PreparedDiff::inserts(prepared)),
                        replacement_index: None,
                        is_event: false,
                    }),
                    Err(inserts::NeedsSwap(_)) => {
                        let mut next = current.clone();

                        inserts::write_params(&mut next, updates);
                        self.prepare_replacement(next, position)
                    }
                }
            }
            PlanDiff::SetEvents { events } => {
                let prepared =
                    PreparedDiff::events(track_index, events).map_err(|error| error.to_string())?;

                Ok(PreparedUpdate {
                    snapshot: SnapshotUpdate::Events(events.clone()),
                    update: EngineUpdate::Diff(prepared),
                    replacement_index: None,
                    is_event: true,
                })
            }
            PlanDiff::SetEventsRange {
                from_frame,
                to_frame,
                events,
            } => {
                let prepared =
                    PreparedDiff::events_range(track_index, *from_frame, *to_frame, events)
                        .map_err(|error| error.to_string())?;

                Ok(PreparedUpdate {
                    snapshot: SnapshotUpdate::EventsRange {
                        from_frame: *from_frame,
                        to_frame: *to_frame,
                        events: events.clone(),
                    },
                    update: EngineUpdate::Diff(prepared),
                    replacement_index: None,
                    is_event: true,
                })
            }
            PlanDiff::SetTimeline {
                duration_frames,
                tempo_map,
            } => Ok(PreparedUpdate {
                snapshot: SnapshotUpdate::Timeline {
                    duration_frames: *duration_frames,
                    tempo_map: tempo_map.clone(),
                },
                update: EngineUpdate::Diff(PreparedDiff::timeline(*duration_frames)),
                replacement_index: None,
                is_event: false,
            }),
            PlanDiff::SetAutomation { lanes } => {
                let prepared = PreparedDiff::automation(&plan_lane_owners(current), lanes)
                    .map_err(|error| error.to_string())?;

                Ok(PreparedUpdate {
                    snapshot: SnapshotUpdate::Automation(lanes.clone()),
                    update: EngineUpdate::Diff(prepared),
                    replacement_index: None,
                    is_event: false,
                })
            }
            PlanDiff::SetTrackParams {
                id,
                gain_db,
                pan,
                mute,
                solo,
            } => {
                let index = *track_index
                    .get(id)
                    .ok_or_else(|| format!("unknown track `{id}`"))?;

                Ok(PreparedUpdate {
                    snapshot: SnapshotUpdate::TrackParams {
                        index,
                        gain_db: *gain_db,
                        pan: *pan,
                        mute: *mute,
                        solo: *solo,
                    },
                    update: EngineUpdate::Diff(PreparedDiff::track_params(
                        index, *gain_db, *pan, *mute, *solo,
                    )),
                    replacement_index: None,
                    is_event: false,
                })
            }
        }
    }

    fn prepare_replacement(
        &self,
        plan: RenderPlan,
        position: u64,
    ) -> Result<PreparedUpdate, String> {
        let shared = Arc::new(plan);
        let prepared = crate::background::prepare_live(|| {
            Engine::prepare_with(&shared, self.engine_factories())
        })
        .map_err(|error| format!("cannot prepare plan: {error}"))?;
        let chase = chase_events(&shared, position);
        let index = plan_track_index(&shared);

        Ok(PreparedUpdate {
            snapshot: SnapshotUpdate::Replaced(Arc::clone(&shared)),
            update: EngineUpdate::Swap(prepared, position, chase),
            replacement_index: Some(index),
            is_event: false,
        })
    }
}

pub(super) struct PreparedUpdate {
    pub(super) snapshot: SnapshotUpdate,
    pub(super) update: EngineUpdate,
    pub(super) replacement_index: Option<BTreeMap<String, u16>>,
    pub(super) is_event: bool,
}

pub(super) enum SnapshotUpdate {
    Replaced(Arc<RenderPlan>),
    Inserts(Vec<nodaw_dsp::plan::InsertParamsUpdate>),
    Events(Vec<PlanEvent>),
    EventsRange {
        from_frame: u64,
        to_frame: u64,
        events: Vec<PlanEvent>,
    },
    Timeline {
        duration_frames: u64,
        tempo_map: TempoMap,
    },
    Automation(Vec<nodaw_dsp::plan::AutomationLane>),
    TrackParams {
        index: u16,
        gain_db: Option<f32>,
        pan: Option<f32>,
        mute: Option<bool>,
        solo: Option<bool>,
    },
}

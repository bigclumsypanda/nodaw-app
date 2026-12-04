use std::collections::BTreeMap;

use crate::plan::{AutomationLane, InsertParamsUpdate, InsertScope, PlanDiff};

pub const MAX_PENDING_EVENT_UPDATES: usize = 32;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum CoalesceOutcome {
    Queued,
    Coalesced,
}

#[derive(Default)]
pub struct UpdateCoalescer {
    structural: Option<PlanDiff>,
    timeline: Option<PlanDiff>,
    events: Vec<PlanDiff>,
    params: BTreeMap<String, TrackParamsUpdate>,
    // `SetAutomation` replaces every lane: keep only the latest list; merging per track drops other tracks' lanes.
    automation: Option<Vec<AutomationLane>>,
    inserts: BTreeMap<(InsertScope, String, u32), InsertParamsUpdate>,
}

#[derive(Default, Clone, Copy)]
struct TrackParamsUpdate {
    gain_db: Option<f32>,
    pan: Option<f32>,
    mute: Option<bool>,
    solo: Option<bool>,
}

impl UpdateCoalescer {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn is_empty(&self) -> bool {
        self.structural.is_none()
            && self.timeline.is_none()
            && self.events.is_empty()
            && self.params.is_empty()
            && self.automation.is_none()
            && self.inserts.is_empty()
    }

    pub fn depth(&self) -> usize {
        self.structural.is_some() as usize
            + self.timeline.is_some() as usize
            + self.events.len()
            + self.params.len()
            + self.automation.is_some() as usize
            + self.inserts.len()
    }

    pub fn pending_event_updates(&self) -> usize {
        self.events.len()
    }

    pub fn collapse_events(&mut self, events: Vec<crate::plan::PlanEvent>) {
        self.events.clear();
        self.events.push(PlanDiff::SetEvents { events });
    }

    pub fn push(&mut self, diff: PlanDiff) -> CoalesceOutcome {
        match diff {
            PlanDiff::ReplacePlan { .. } => {
                self.timeline = None;
                self.events.clear();
                self.params.clear();
                self.automation = None;
                self.inserts.clear();
                self.structural = Some(diff);

                CoalesceOutcome::Coalesced
            }
            PlanDiff::SetEvents { .. } => {
                self.events.clear();
                self.events.push(diff);

                CoalesceOutcome::Coalesced
            }
            PlanDiff::SetEventsRange { .. } => {
                self.events.push(diff);

                CoalesceOutcome::Queued
            }
            PlanDiff::SetTimeline { .. } => {
                self.timeline = Some(diff);

                CoalesceOutcome::Coalesced
            }
            PlanDiff::SetTrackParams {
                id,
                gain_db,
                pan,
                mute,
                solo,
            } => {
                let pending = self.params.entry(id).or_default();
                let had_any = pending.gain_db.is_some()
                    || pending.pan.is_some()
                    || pending.mute.is_some()
                    || pending.solo.is_some();

                if gain_db.is_some() {
                    pending.gain_db = gain_db;
                }

                if pan.is_some() {
                    pending.pan = pan;
                }

                if mute.is_some() {
                    pending.mute = mute;
                }

                if solo.is_some() {
                    pending.solo = solo;
                }

                if had_any {
                    CoalesceOutcome::Coalesced
                } else {
                    CoalesceOutcome::Queued
                }
            }
            PlanDiff::SetInsertParams { updates } => {
                let mut merged = false;

                for update in updates {
                    merged |= self
                        .inserts
                        .insert((update.scope, update.owner.clone(), update.index), update)
                        .is_some();
                }

                if merged {
                    CoalesceOutcome::Coalesced
                } else {
                    CoalesceOutcome::Queued
                }
            }
            PlanDiff::SetAutomation { lanes } => {
                let merged = self.automation.replace(lanes).is_some();

                if merged {
                    CoalesceOutcome::Coalesced
                } else {
                    CoalesceOutcome::Queued
                }
            }
        }
    }

    pub fn drain(&mut self) -> Vec<PlanDiff> {
        let mut updates = Vec::with_capacity(self.depth());

        if let Some(structural) = self.structural.take() {
            updates.push(structural);

            return updates;
        }

        if let Some(timeline) = self.timeline.take() {
            updates.push(timeline);
        }

        updates.append(&mut self.events);

        for (id, pending) in std::mem::take(&mut self.params) {
            updates.push(PlanDiff::SetTrackParams {
                id,
                gain_db: pending.gain_db,
                pan: pending.pan,
                mute: pending.mute,
                solo: pending.solo,
            });
        }

        if let Some(lanes) = self.automation.take() {
            updates.push(PlanDiff::SetAutomation { lanes });
        }

        let inserts: Vec<InsertParamsUpdate> =
            std::mem::take(&mut self.inserts).into_values().collect();

        if !inserts.is_empty() {
            updates.push(PlanDiff::SetInsertParams { updates: inserts });
        }

        updates
    }
}

#[cfg(test)]
mod tests {
    use super::{CoalesceOutcome, UpdateCoalescer, MAX_PENDING_EVENT_UPDATES};
    use crate::plan::{
        AutomationLane, AutomationPoint, AutomationShape, AutomationTarget, PlanDiff, PlanEvent,
        PlanEventKind,
    };

    fn params(id: &str, gain_db: Option<f32>) -> PlanDiff {
        PlanDiff::SetTrackParams {
            id: id.into(),
            gain_db,
            pan: None,
            mute: None,
            solo: None,
        }
    }

    fn note_on(frame: u64) -> PlanEvent {
        PlanEvent {
            frame,
            kind: PlanEventKind::NoteOn {
                track: "pad".into(),
                id: frame + 1,
                pitch: 60,
                velocity: 100,
                articulation: None,
                glide: false,
            },
        }
    }

    #[test]
    fn parameters_merge_per_track_with_the_latest_value_winning() {
        let mut coalescer = UpdateCoalescer::new();

        for step in 0..100 {
            coalescer.push(params("pad", Some(-(step as f32))));
        }

        coalescer.push(PlanDiff::SetTrackParams {
            id: "pad".into(),
            gain_db: None,
            pan: Some(0.5),
            mute: None,
            solo: None,
        });
        coalescer.push(params("bass", Some(-3.0)));

        let updates = coalescer.drain();

        assert_eq!(updates.len(), 2);

        for update in &updates {
            if let PlanDiff::SetTrackParams {
                id, gain_db, pan, ..
            } = update
            {
                if id == "pad" {
                    assert_eq!(*gain_db, Some(-99.0));
                    assert_eq!(*pan, Some(0.5));
                } else {
                    assert_eq!(id, "bass");
                    assert_eq!(*gain_db, Some(-3.0));
                }
            }
        }
    }

    #[test]
    fn events_keep_arrival_order_and_a_full_list_supersedes_ranges() {
        let mut coalescer = UpdateCoalescer::new();

        coalescer.push(PlanDiff::SetEventsRange {
            from_frame: 0,
            to_frame: 10,
            events: vec![note_on(0)],
        });
        coalescer.push(PlanDiff::SetEventsRange {
            from_frame: 10,
            to_frame: 20,
            events: vec![note_on(10)],
        });

        assert_eq!(coalescer.pending_event_updates(), 2);

        let updates = coalescer.drain();

        assert_eq!(updates.len(), 2);
        assert!(matches!(updates[0], PlanDiff::SetEventsRange { .. }));
        assert!(matches!(updates[1], PlanDiff::SetEventsRange { .. }));

        coalescer.push(PlanDiff::SetEventsRange {
            from_frame: 0,
            to_frame: 10,
            events: vec![note_on(0)],
        });
        coalescer.push(PlanDiff::SetEvents {
            events: vec![note_on(30)],
        });

        let updates = coalescer.drain();

        assert_eq!(updates.len(), 1);
        assert!(matches!(updates[0], PlanDiff::SetEvents { .. }));
    }

    #[test]
    fn structural_updates_supersede_everything_pending_and_are_never_dropped() {
        let mut coalescer = UpdateCoalescer::new();
        let plan = crate::testing::fixture_plan();

        coalescer.push(params("pad", Some(-3.0)));
        coalescer.push(PlanDiff::SetEventsRange {
            from_frame: 0,
            to_frame: 10,
            events: vec![note_on(0)],
        });
        coalescer.push(PlanDiff::SetTimeline {
            duration_frames: 1_000,
            tempo_map: crate::plan::TempoMap {
                bpm: 120.0,
                changes: Vec::new(),
                meters: None,
            },
        });
        coalescer.push(PlanDiff::ReplacePlan {
            plan: Box::new(plan.clone()),
        });
        coalescer.push(PlanDiff::ReplacePlan {
            plan: Box::new(plan),
        });

        assert_eq!(coalescer.depth(), 1);

        let updates = coalescer.drain();

        assert_eq!(updates.len(), 1);
        assert!(matches!(updates[0], PlanDiff::ReplacePlan { .. }));
    }

    #[test]
    fn automation_keeps_the_latest_lane_list_and_collapse_replaces_ranges() {
        let mut coalescer = UpdateCoalescer::new();

        for step in 0..10 {
            coalescer.push(PlanDiff::SetAutomation {
                lanes: vec![AutomationLane {
                    scope: None,
                    track: "pad".into(),
                    target: AutomationTarget::GainDb,
                    points: vec![AutomationPoint {
                        frame: 0,
                        value: -(step as f32),
                        shape: AutomationShape::Linear,
                    }],
                }],
            });
        }

        coalescer.push(PlanDiff::SetAutomation {
            lanes: vec![AutomationLane {
                scope: None,
                track: "bass".into(),
                target: AutomationTarget::Pan,
                points: vec![AutomationPoint {
                    frame: 0,
                    value: 0.5,
                    shape: AutomationShape::Linear,
                }],
            }],
        });

        let updates = coalescer.drain();

        assert_eq!(updates.len(), 1);
        assert!(matches!(
            &updates[0],
            PlanDiff::SetAutomation { lanes } if lanes.len() == 1 && lanes[0].track == "bass"
        ));

        for step in 0..MAX_PENDING_EVENT_UPDATES {
            coalescer.push(PlanDiff::SetEventsRange {
                from_frame: step as u64,
                to_frame: step as u64 + 1,
                events: vec![note_on(step as u64)],
            });
        }

        assert_eq!(coalescer.pending_event_updates(), MAX_PENDING_EVENT_UPDATES);

        coalescer.collapse_events(vec![note_on(0), note_on(1)]);

        let updates = coalescer.drain();

        assert_eq!(updates.len(), 1);
        assert!(matches!(&updates[0], PlanDiff::SetEvents { events } if events.len() == 2));
    }

    #[test]
    fn coalesce_outcome_reports_merges() {
        let mut coalescer = UpdateCoalescer::new();

        assert_eq!(
            coalescer.push(params("pad", Some(1.0))),
            CoalesceOutcome::Queued
        );
        assert_eq!(
            coalescer.push(params("pad", Some(2.0))),
            CoalesceOutcome::Coalesced
        );
        assert_eq!(
            coalescer.push(PlanDiff::SetEvents { events: Vec::new() }),
            CoalesceOutcome::Coalesced
        );
    }
}

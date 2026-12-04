use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::{PlanEvent, RenderPlan, TempoMap};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub enum PlanDiff {
    SetTrackParams {
        id: String,
        gain_db: Option<f32>,
        pan: Option<f32>,
        mute: Option<bool>,
        solo: Option<bool>,
    },
    SetEvents {
        events: Vec<PlanEvent>,
    },
    SetEventsRange {
        from_frame: u64,
        to_frame: u64,
        events: Vec<PlanEvent>,
    },
    SetTimeline {
        duration_frames: u64,
        tempo_map: TempoMap,
    },
    SetAutomation {
        lanes: Vec<AutomationLane>,
    },
    SetInsertParams {
        updates: Vec<InsertParamsUpdate>,
    },
    ReplacePlan {
        plan: Box<RenderPlan>,
    },
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Ord, PartialOrd, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub enum InsertScope {
    Track,
    Bus,
    Master,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct InsertParamsUpdate {
    pub scope: InsertScope,
    pub owner: String,
    pub index: u32,
    #[ts(type = "unknown")]
    pub params: serde_json::Value,
}

impl RenderPlan {
    pub fn insert_mut(
        &mut self,
        scope: InsertScope,
        owner: &str,
        index: u32,
    ) -> Option<&mut super::InsertPlan> {
        let inserts = match scope {
            InsertScope::Track => {
                &mut self
                    .tracks
                    .iter_mut()
                    .find(|track| track.id == owner)?
                    .inserts
            }
            InsertScope::Bus => &mut self.buses.iter_mut().find(|bus| bus.id == owner)?.inserts,
            InsertScope::Master => &mut self.master.inserts,
        };

        inserts.get_mut(index as usize)
    }

    pub fn apply(&mut self, diff: &PlanDiff) {
        match diff {
            PlanDiff::SetTrackParams {
                id,
                gain_db,
                pan,
                mute,
                solo,
            } => {
                if let Some(track) = self.tracks.iter_mut().find(|track| track.id == *id) {
                    track.gain_db = gain_db.unwrap_or(track.gain_db);
                    track.pan = pan.unwrap_or(track.pan);
                    track.mute = mute.unwrap_or(track.mute);
                    track.solo = solo.unwrap_or(track.solo);
                }
            }
            PlanDiff::SetEvents { events } => self.events = events.clone(),
            PlanDiff::SetEventsRange {
                from_frame,
                to_frame,
                events,
            } => {
                let start = self
                    .events
                    .partition_point(|event| event.frame < *from_frame);
                let end = self.events.partition_point(|event| event.frame < *to_frame);

                self.events.splice(start..end, events.iter().cloned());
            }
            PlanDiff::SetTimeline {
                duration_frames,
                tempo_map,
            } => {
                self.duration_frames = *duration_frames;
                self.tempo_map = tempo_map.clone();
            }
            PlanDiff::SetAutomation { lanes } => self.automation = lanes.clone(),
            PlanDiff::SetInsertParams { updates } => {
                for update in updates {
                    if let Some(insert) = self.insert_mut(update.scope, &update.owner, update.index)
                    {
                        insert.params = update.params.clone();
                    }
                }
            }
            PlanDiff::ReplacePlan { plan } => *self = (**plan).clone(),
        }
    }

    pub fn insert(
        &self,
        scope: InsertScope,
        owner: &str,
        index: u32,
    ) -> Option<&super::InsertPlan> {
        let inserts = match scope {
            InsertScope::Track => &self.tracks.iter().find(|track| track.id == owner)?.inserts,
            InsertScope::Bus => &self.buses.iter().find(|bus| bus.id == owner)?.inserts,
            InsertScope::Master => &self.master.inserts,
        };

        inserts.get(index as usize)
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct AutomationLane {
    pub track: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub scope: Option<LaneScope>,
    pub target: AutomationTarget,
    pub points: Vec<AutomationPoint>,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Ord, PartialOrd, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub enum LaneScope {
    Bus,
    Master,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Ord, PartialOrd, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub enum AutomationTarget {
    GainDb,
    Pan,
    FilterCutoffHz,
    Insert { slot: u8, param: AutomationParam },
    SendDb { slot: u8 },
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Ord, PartialOrd, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub enum AutomationParam {
    CutoffHz,
    Resonance,
    Mix,
    Amount,
    ThresholdDb,
    Ratio,
    Feedback,
    DriveDb,
    Depth,
    BandGainDb { band: u8 },
    BandHz { band: u8 },
    PluginParam { id: u32 },
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct AutomationPoint {
    pub frame: u64,
    pub value: f32,
    pub shape: AutomationShape,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub enum AutomationShape {
    Linear,
    Exp,
}

use std::collections::BTreeMap;

use super::{
    finite, PlanError, MAX_AUTOMATION_LANES, MAX_AUTOMATION_POINTS, MAX_PLUGIN_PARAM_LANES,
};
use crate::plan::{AutomationParam, AutomationTarget, LaneScope, RenderPlan};

pub(super) fn validate_automation(plan: &RenderPlan) -> Result<(), PlanError> {
    if plan.automation.len() > MAX_AUTOMATION_LANES {
        return Err(PlanError::new("automation", "too many lanes"));
    }

    let mut points = 0usize;
    let mut plugin_lanes: BTreeMap<(u8, &str, u8), usize> = BTreeMap::new();

    for (index, lane) in plan.automation.iter().enumerate() {
        let base = format!("automation[{index}]");

        let (inserts, sends, owner) = match lane.scope {
            None => {
                let Some(track) = plan.tracks.iter().find(|track| track.id == lane.track) else {
                    return Err(PlanError::new(
                        &base,
                        format!("unknown track `{}`", lane.track),
                    ));
                };

                (track.inserts.len(), track.sends.len(), 0u8)
            }
            Some(LaneScope::Bus) => {
                let Some(bus) = plan.buses.iter().find(|bus| bus.id == lane.track) else {
                    return Err(PlanError::new(
                        &base,
                        format!("unknown bus `{}`", lane.track),
                    ));
                };

                (bus.inserts.len(), 0, 1u8)
            }
            Some(LaneScope::Master) => (plan.master.inserts.len(), 0, 2u8),
        };

        if owner > 0
            && !matches!(
                lane.target,
                AutomationTarget::GainDb | AutomationTarget::Insert { .. }
            )
        {
            return Err(PlanError::new(
                &base,
                "a bus or master lane moves its fader or an insert",
            ));
        }

        match lane.target {
            AutomationTarget::Insert { slot, .. } if slot as usize >= inserts => {
                return Err(PlanError::new(
                    &base,
                    format!("insert slot {slot} does not exist"),
                ));
            }
            AutomationTarget::SendDb { slot } if slot as usize >= sends => {
                return Err(PlanError::new(
                    &base,
                    format!("send slot {slot} does not exist"),
                ));
            }
            _ => {}
        }

        if let AutomationTarget::Insert {
            slot,
            param: AutomationParam::PluginParam { .. },
        } = lane.target
        {
            let count = plugin_lanes
                .entry((owner, lane.track.as_str(), slot))
                .or_default();

            *count += 1;

            if *count > MAX_PLUGIN_PARAM_LANES {
                return Err(PlanError::new(
                    &base,
                    format!("more than {MAX_PLUGIN_PARAM_LANES} plugin parameter lanes on insert {slot}"),
                ));
            }
        }

        points += lane.points.len();

        if points > MAX_AUTOMATION_POINTS {
            return Err(PlanError::new("automation", "too many points"));
        }

        let mut previous = 0u64;

        for (point_index, point) in lane.points.iter().enumerate() {
            if point_index > 0 && point.frame < previous {
                return Err(PlanError::new(&base, "points must be ordered by frame"));
            }

            previous = point.frame;
            finite(&base, point.value)?;

            let positive = matches!(
                lane.target,
                AutomationTarget::FilterCutoffHz
                    | AutomationTarget::Insert {
                        param: AutomationParam::CutoffHz
                            | AutomationParam::Resonance
                            | AutomationParam::Ratio
                            | AutomationParam::BandHz { .. },
                        ..
                    }
            );

            if positive && point.value <= 0.0 {
                return Err(PlanError::new(
                    &base,
                    "cutoff, resonance, ratio and band frequency automation must be positive",
                ));
            }
        }
    }

    Ok(())
}

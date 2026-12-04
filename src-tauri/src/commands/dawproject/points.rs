use std::collections::BTreeMap;

use nodaw_dsp::plan::{PlanEventKind, RenderPlan};

use crate::commands::handoff::{frame_to_beats, IdGen};

type TrackPoints = BTreeMap<Option<u8>, Vec<(f64, f64)>>;

pub(super) fn track_points(plan: &RenderPlan, track: &str) -> TrackPoints {
    let mut points = TrackPoints::new();

    for event in &plan.events {
        let (lane, value) = match &event.kind {
            PlanEventKind::Control {
                track: owner,
                controller,
                value,
            } if owner == track => (Some(*controller), f64::from(*value) / 127.0),
            PlanEventKind::PitchBend {
                track: owner,
                semitones,
            } if owner == track => (None, f64::from(*semitones)),
            _ => continue,
        };

        points
            .entry(lane)
            .or_default()
            .push((frame_to_beats(plan, event.frame), value));
    }

    points
}

pub(super) fn points_xml(
    out: &mut String,
    points: &TrackPoints,
    channel: u8,
    ids: &mut IdGen,
    indent: &str,
) {
    for (lane, values) in points {
        let (unit, target, interpolation) = match lane {
            Some(controller) => (
                "normalized",
                format!("<Target expression=\"channelController\" channel=\"{channel}\" controller=\"{controller}\"/>"),
                if *controller == 64 { "hold" } else { "linear" },
            ),
            None => (
                "semitones",
                format!("<Target expression=\"pitchBend\" channel=\"{channel}\"/>"),
                "linear",
            ),
        };

        out.push_str(&format!(
            "{indent}<Points unit=\"{unit}\" id=\"{}\">\n",
            ids.next()
        ));
        out.push_str(&format!("{indent}  {target}\n"));

        for (time, value) in values {
            out.push_str(&format!(
                "{indent}  <RealPoint time=\"{time:.6}\" value=\"{value:.6}\" interpolation=\"{interpolation}\"/>\n"
            ));
        }

        out.push_str(&format!("{indent}</Points>\n"));
    }
}

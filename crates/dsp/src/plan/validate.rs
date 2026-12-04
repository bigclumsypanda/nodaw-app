mod automation;

use automation::validate_automation;

use std::collections::{BTreeMap, BTreeSet};
use std::fmt;

use super::{
    Articulation, BusPlan, PlanDiff, PlanEventKind, RenderPlan, INTERNAL_SAMPLE_RATE,
    MAX_DURATION_FRAMES, PLAN_VERSION,
};

pub const MAX_TRACKS: usize = 256;
pub const MAX_BUSES: usize = 32;
pub const MAX_EVENTS: usize = 500_000;
pub const MAX_CUSTOM_ARTICULATIONS: u8 = 64;
pub const MAX_AUTOMATION_LANES: usize = 4 * MAX_TRACKS;
pub const MAX_AUTOMATION_POINTS: usize = 100_000;
pub const MAX_PLUGIN_PARAM_LANES: usize = 32;
pub const MAX_INSERTS: usize = 24;
pub const MAX_SENDS: usize = 8;
pub const MAX_NAME_BYTES: usize = 128;
pub const MAX_DELAY_FRAMES: u32 = 96_000;
// Bounds on one params value: a plan is untrusted webview input, so junk is rejected before any graph is built.
pub const MAX_PARAMS_NODES: usize = 1_024;
pub const MAX_PARAMS_DEPTH: usize = 12;
pub const MAX_PARAMS_STRING_BYTES: usize = 512;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PlanError {
    pub path: String,
    pub message: String,
}

impl PlanError {
    pub fn new(path: impl Into<String>, message: impl Into<String>) -> Self {
        Self {
            path: path.into(),
            message: message.into(),
        }
    }
}

impl fmt::Display for PlanError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(formatter, "{}: {}", self.path, self.message)
    }
}

impl std::error::Error for PlanError {}

fn finite(path: &str, value: f32) -> Result<(), PlanError> {
    if value.is_finite() {
        return Ok(());
    }

    Err(PlanError::new(path, "must be a finite number"))
}

fn db(path: &str, value: f32) -> Result<(), PlanError> {
    finite(path, value)?;

    if !(-120.0..=24.0).contains(&value) {
        return Err(PlanError::new(path, "gain must be within -120..24 dB"));
    }

    Ok(())
}

fn name(path: &str, value: &str) -> Result<(), PlanError> {
    if value.is_empty() || value.len() > MAX_NAME_BYTES {
        return Err(PlanError::new(path, "id must be 1..128 bytes"));
    }

    Ok(())
}

fn inserts(path: &str, inserts: &[super::InsertPlan]) -> Result<(), PlanError> {
    if inserts.len() > MAX_INSERTS {
        return Err(PlanError::new(
            path,
            format!("at most {MAX_INSERTS} inserts"),
        ));
    }

    for (index, insert) in inserts.iter().enumerate() {
        if insert.kind.is_empty() || insert.kind.len() > MAX_NAME_BYTES {
            return Err(PlanError::new(
                format!("{path}[{index}].kind"),
                "kind must be 1..128 bytes",
            ));
        }

        params(&format!("{path}[{index}].params"), &insert.params)?;
    }

    Ok(())
}

fn vinyl_params(path: &str, value: &serde_json::Value) -> Result<(), PlanError> {
    let parsed =
        crate::vinyl::VinylParams::parse(value).map_err(|message| PlanError::new(path, message))?;

    for (index, source) in parsed.sources.iter().enumerate() {
        if let crate::vinyl::VinylSource::Rendered(render) = source {
            params(
                &format!("{path}.sources[{index}].instrument.params"),
                &render.instrument.params,
            )?;
        }
    }

    Ok(())
}

fn params(path: &str, value: &serde_json::Value) -> Result<(), PlanError> {
    let mut budget = MAX_PARAMS_NODES;

    visit_params(path, value, 0, &mut budget)
}

fn visit_params(
    path: &str,
    value: &serde_json::Value,
    depth: usize,
    budget: &mut usize,
) -> Result<(), PlanError> {
    if depth > MAX_PARAMS_DEPTH {
        return Err(PlanError::new(
            path,
            format!("params nest deeper than {MAX_PARAMS_DEPTH} levels"),
        ));
    }

    if *budget == 0 {
        return Err(PlanError::new(
            path,
            format!("params hold more than {MAX_PARAMS_NODES} entries"),
        ));
    }

    *budget -= 1;

    match value {
        serde_json::Value::Null | serde_json::Value::Bool(_) => Ok(()),
        serde_json::Value::Number(number) => {
            if number.as_f64().map(f64::is_finite).unwrap_or(false) {
                return Ok(());
            }

            Err(PlanError::new(path, "params numbers must be finite"))
        }
        serde_json::Value::String(text) => {
            if text.len() <= MAX_PARAMS_STRING_BYTES {
                return Ok(());
            }

            Err(PlanError::new(
                path,
                format!("params strings must be at most {MAX_PARAMS_STRING_BYTES} bytes"),
            ))
        }
        serde_json::Value::Array(items) => {
            for (index, item) in items.iter().enumerate() {
                visit_params(&format!("{path}[{index}]"), item, depth + 1, budget)?;
            }

            Ok(())
        }
        serde_json::Value::Object(map) => {
            for (key, item) in map {
                if key.len() > MAX_NAME_BYTES {
                    return Err(PlanError::new(
                        path,
                        format!("params keys must be at most {MAX_NAME_BYTES} bytes"),
                    ));
                }

                visit_params(&format!("{path}.{key}"), item, depth + 1, budget)?;
            }

            Ok(())
        }
    }
}

pub fn validate_plan(plan: &RenderPlan) -> Result<(), PlanError> {
    if plan.version != PLAN_VERSION {
        return Err(PlanError::new(
            "version",
            format!(
                "unsupported plan version {} (engine speaks {PLAN_VERSION})",
                plan.version
            ),
        ));
    }

    if plan.sample_rate != INTERNAL_SAMPLE_RATE {
        return Err(PlanError::new(
            "sampleRate",
            format!("must be {INTERNAL_SAMPLE_RATE}; convert at the boundary"),
        ));
    }

    if plan.duration_frames > MAX_DURATION_FRAMES {
        return Err(PlanError::new(
            "durationFrames",
            format!("must be at most {MAX_DURATION_FRAMES} frames (3 600 s)"),
        ));
    }

    finite("tempoMap.bpm", plan.tempo_map.bpm as f32)?;

    if plan.tempo_map.bpm <= 0.0 {
        return Err(PlanError::new("tempoMap.bpm", "must be positive"));
    }

    if plan.tracks.len() > MAX_TRACKS {
        return Err(PlanError::new(
            "tracks",
            format!("at most {MAX_TRACKS} tracks"),
        ));
    }

    if plan.buses.len() > MAX_BUSES {
        return Err(PlanError::new(
            "buses",
            format!("at most {MAX_BUSES} buses"),
        ));
    }

    if plan.events.len() > MAX_EVENTS {
        return Err(PlanError::new(
            "events",
            format!("at most {MAX_EVENTS} events"),
        ));
    }

    let bus_index = validate_buses(plan)?;
    validate_tracks(plan, &bus_index)?;
    db("master.gainDb", plan.master.gain_db)?;
    inserts("master.inserts", &plan.master.inserts)?;
    validate_events(plan)?;
    validate_automation(plan)?;

    Ok(())
}

fn validate_buses(plan: &RenderPlan) -> Result<BTreeMap<&str, usize>, PlanError> {
    let mut index = BTreeMap::new();

    for (position, bus) in plan.buses.iter().enumerate() {
        name(&format!("buses[{position}].id"), &bus.id)?;

        if index.insert(bus.id.as_str(), position).is_some() {
            return Err(PlanError::new(
                "buses",
                format!("duplicate bus `{}`", bus.id),
            ));
        }
    }

    for (position, bus) in plan.buses.iter().enumerate() {
        validate_bus(plan, position, bus, &index)?;
    }

    Ok(index)
}

fn validate_bus(
    plan: &RenderPlan,
    position: usize,
    bus: &BusPlan,
    index: &BTreeMap<&str, usize>,
) -> Result<(), PlanError> {
    let base = format!("buses[{position}]");
    db(&format!("{base}.gainDb"), bus.gain_db)?;
    finite(&format!("{base}.pan"), bus.pan)?;

    if !(-1.0..=1.0).contains(&bus.pan) {
        return Err(PlanError::new(
            format!("{base}.pan"),
            "must be within -1..1",
        ));
    }

    inserts(&format!("{base}.inserts"), &bus.inserts)?;

    if bus.output != "master" && !index.contains_key(bus.output.as_str()) {
        return Err(PlanError::new(
            format!("{base}.output"),
            format!("unknown bus `{}`", bus.output),
        ));
    }

    let mut seen = BTreeSet::new();
    let mut cursor = bus.output.as_str();

    while cursor != "master" {
        if !seen.insert(cursor) {
            return Err(PlanError::new(
                format!("{base}.output"),
                "bus routing must be acyclic",
            ));
        }

        let next = index
            .get(cursor)
            .map(|next| plan.buses[*next].output.as_str())
            .ok_or_else(|| PlanError::new(format!("{base}.output"), "unknown bus"))?;
        cursor = next;
    }

    Ok(())
}

fn validate_tracks(plan: &RenderPlan, bus_index: &BTreeMap<&str, usize>) -> Result<(), PlanError> {
    for (index, track) in plan.tracks.iter().enumerate() {
        let base = format!("tracks[{index}]");
        name(&format!("{base}.id"), &track.id)?;
        db(
            &format!("{base}.instrument.gainDb"),
            track.instrument.gain_db,
        )?;

        if track.instrument.kind.is_empty() || track.instrument.kind.len() > MAX_NAME_BYTES {
            return Err(PlanError::new(
                format!("{base}.instrument.kind"),
                "kind must be 1..128 bytes",
            ));
        }

        if track.instrument.kind == crate::vinyl::VINYL {
            vinyl_params(
                &format!("{base}.instrument.params"),
                &track.instrument.params,
            )?;
        } else {
            params(
                &format!("{base}.instrument.params"),
                &track.instrument.params,
            )?;
        }

        db(&format!("{base}.gainDb"), track.gain_db)?;
        finite(&format!("{base}.pan"), track.pan)?;

        if !(-1.0..=1.0).contains(&track.pan) {
            return Err(PlanError::new(
                format!("{base}.pan"),
                "must be within -1..1",
            ));
        }

        if track.bus != "master" && !bus_index.contains_key(track.bus.as_str()) {
            return Err(PlanError::new(
                format!("{base}.bus"),
                format!("unknown bus `{}`", track.bus),
            ));
        }

        inserts(&format!("{base}.inserts"), &track.inserts)?;

        if track.sends.len() > MAX_SENDS {
            return Err(PlanError::new(
                format!("{base}.sends"),
                format!("at most {MAX_SENDS} sends"),
            ));
        }

        for send in &track.sends {
            if !bus_index.contains_key(send.bus.as_str()) {
                return Err(PlanError::new(
                    format!("{base}.sends"),
                    format!("unknown bus `{}`", send.bus),
                ));
            }

            db(&format!("{base}.sends.gainDb"), send.gain_db)?;
        }
    }

    Ok(())
}

fn validate_events(plan: &RenderPlan) -> Result<(), PlanError> {
    let mut previous = 0u64;

    for (index, event) in plan.events.iter().enumerate() {
        let base = format!("events[{index}]");

        if index > 0 && event.frame < previous {
            return Err(PlanError::new(&base, "events must be ordered by frame"));
        }

        previous = event.frame;
        let track = event.kind.track();

        if !plan.tracks.iter().any(|candidate| candidate.id == track) {
            return Err(PlanError::new(&base, format!("unknown track `{track}`")));
        }

        match &event.kind {
            PlanEventKind::NoteOn {
                pitch,
                velocity,
                articulation,
                ..
            } => {
                if *pitch > 127 || *velocity == 0 || *velocity > 127 {
                    return Err(PlanError::new(&base, "pitch 0..127 and velocity 1..127"));
                }

                if let Some(
                    Articulation::Custom(index) | Articulation::Reversed { layer: index, .. },
                ) = articulation
                {
                    if *index >= MAX_CUSTOM_ARTICULATIONS {
                        return Err(PlanError::new(
                            &base,
                            format!("custom articulation must be 0..{MAX_CUSTOM_ARTICULATIONS}"),
                        ));
                    }
                }

                if let Some(Articulation::Reversed { align_frames, .. }) = articulation {
                    if *align_frames == 0 || u64::from(*align_frames) > MAX_DURATION_FRAMES {
                        return Err(PlanError::new(
                            &base,
                            format!("alignFrames must be 1..={MAX_DURATION_FRAMES}"),
                        ));
                    }
                }
            }
            PlanEventKind::NoteOff { pitch, .. } => {
                if *pitch > 127 {
                    return Err(PlanError::new(&base, "pitch must be 0..127"));
                }
            }
            PlanEventKind::Control {
                controller, value, ..
            } => {
                if *controller > 127 || *value > 127 {
                    return Err(PlanError::new(&base, "controller and value must be 0..127"));
                }
            }
            PlanEventKind::Midi {
                status,
                data1,
                data2,
                ..
            } => {
                if !(0x80..=0xEF).contains(status) || *data1 > 127 || *data2 > 127 {
                    return Err(PlanError::new(
                        &base,
                        "a MIDI event is a channel voice message with data bytes 0..127",
                    ));
                }
            }
            PlanEventKind::PitchBend { semitones, .. } => {
                finite(&base, *semitones)?;

                if semitones.abs() > 24.0 {
                    return Err(PlanError::new(
                        &base,
                        "pitch bend must be within ±24 semitones",
                    ));
                }
            }
        }
    }

    Ok(())
}

pub fn validate_in_place_diff(diff: &PlanDiff, plan: &RenderPlan) -> Result<(), PlanError> {
    match diff {
        PlanDiff::SetTrackParams {
            id, gain_db, pan, ..
        } => {
            if !plan.tracks.iter().any(|track| track.id == *id) {
                return Err(PlanError::new("diff.id", format!("unknown track `{id}`")));
            }

            if let Some(value) = gain_db {
                db("diff.gainDb", *value)?;
            }

            if let Some(value) = pan {
                finite("diff.pan", *value)?;
            }

            Ok(())
        }
        PlanDiff::SetEvents { events } => {
            let mut probe = plan.clone();
            probe.events = events.clone();

            validate_events(&probe)
        }
        PlanDiff::SetEventsRange {
            from_frame,
            to_frame,
            events,
        } => {
            if to_frame < from_frame {
                return Err(PlanError::new(
                    "diff.toFrame",
                    "range end must not precede its start",
                ));
            }

            let mut probe = plan.clone();
            probe.events = events.clone();

            validate_events(&probe)?;

            for (index, event) in events.iter().enumerate() {
                if event.frame < *from_frame || event.frame >= *to_frame {
                    return Err(PlanError::new(
                        format!("diff.events[{index}].frame"),
                        "event outside the patched range",
                    ));
                }
            }

            Ok(())
        }
        PlanDiff::SetTimeline {
            duration_frames,
            tempo_map,
        } => {
            if *duration_frames > MAX_DURATION_FRAMES {
                return Err(PlanError::new(
                    "diff.durationFrames",
                    format!("must be at most {MAX_DURATION_FRAMES} frames (3 600 s)"),
                ));
            }

            finite("diff.tempoMap.bpm", tempo_map.bpm as f32)?;

            if tempo_map.bpm <= 0.0 {
                return Err(PlanError::new("diff.tempoMap.bpm", "must be positive"));
            }

            Ok(())
        }
        PlanDiff::SetAutomation { lanes } => {
            let mut probe = plan.clone();
            probe.automation = lanes.clone();

            validate_automation(&probe)
        }
        PlanDiff::SetInsertParams { updates } => {
            for (index, update) in updates.iter().enumerate() {
                let path = format!("diff.updates[{index}]");

                if plan
                    .insert(update.scope, &update.owner, update.index)
                    .is_none()
                {
                    return Err(PlanError::new(
                        &path,
                        format!("no insert {} of `{}`", update.index, update.owner),
                    ));
                }

                params(&format!("{path}.params"), &update.params)?;
            }

            Ok(())
        }
        PlanDiff::ReplacePlan { .. } => Err(PlanError::new(
            "diff.kind",
            "structural diffs go through Engine::prepare/swap",
        )),
    }
}

#[cfg(test)]
mod tests {
    use crate::plan::validate::{MAX_PARAMS_DEPTH, MAX_PARAMS_NODES, MAX_PARAMS_STRING_BYTES};
    use crate::plan::{validate_plan, PlanError, MAX_DURATION_FRAMES};
    use crate::testing::fixture_plan;

    fn error(plan: &crate::plan::RenderPlan) -> PlanError {
        validate_plan(plan).expect_err("plan must be rejected")
    }

    #[test]
    fn rejects_durations_beyond_the_song_limit() {
        let mut plan = fixture_plan();
        plan.duration_frames = MAX_DURATION_FRAMES + 1;
        let error = error(&plan);

        assert_eq!(error.path, "durationFrames");
    }

    #[test]
    fn rejects_reversed_alignments_beyond_a_plan() {
        use crate::plan::{Articulation, PlanEvent, PlanEventKind};

        let reversed = |align_frames: u32| {
            let mut plan = fixture_plan();
            let track = plan.tracks[0].id.clone();

            plan.events = vec![PlanEvent {
                frame: 0,
                kind: PlanEventKind::NoteOn {
                    track,
                    id: 1,
                    pitch: 60,
                    velocity: 100,
                    articulation: Some(Articulation::Reversed {
                        layer: 1,
                        align_frames,
                    }),
                    glide: false,
                },
            }];

            plan
        };

        assert!(validate_plan(&reversed(48_000)).is_ok());
        assert_eq!(error(&reversed(0)).path, "events[0]");
        assert_eq!(error(&reversed(u32::MAX)).path, "events[0]");
    }

    #[test]
    fn rejects_unknown_and_cyclic_bus_routing() {
        let mut plan = fixture_plan();
        plan.buses[0].output = "ghost".into();
        assert_eq!(error(&plan).path, "buses[0].output");

        let mut plan = fixture_plan();
        plan.buses[0].output = "drums".into();
        plan.buses[1].output = "music".into();
        let error = error(&plan);

        assert!(error.message.contains("acyclic"), "{error}");
    }

    #[test]
    fn accepts_master_routed_tracks() {
        let mut plan = fixture_plan();
        plan.tracks[0].bus = "master".into();

        assert!(validate_plan(&plan).is_ok());
    }

    #[test]
    fn rejects_oversized_params_blobs() {
        let mut plan = fixture_plan();
        let junk = serde_json::Value::Array(
            (0..MAX_PARAMS_NODES + 10)
                .map(|index| serde_json::Value::from(index as u64))
                .collect(),
        );
        plan.tracks[0].instrument.params = junk;
        let error = error(&plan);

        assert!(
            error.path.starts_with("tracks[0].instrument.params"),
            "{error}"
        );
        assert!(error.message.contains("entries"), "{error}");
    }

    #[test]
    fn rejects_deeply_nested_and_oversized_string_params() {
        let mut plan = fixture_plan();
        plan.tracks[0].instrument.params = serde_json::json!({
            "name": "x".repeat(MAX_PARAMS_STRING_BYTES + 1),
        });
        let string_error = error(&plan);

        assert!(string_error.message.contains("strings"), "{string_error}");

        let mut nested = serde_json::Value::from(1.0);
        for _ in 0..MAX_PARAMS_DEPTH + 2 {
            nested = serde_json::Value::Array(vec![nested]);
        }
        let mut plan = fixture_plan();
        plan.tracks[0].instrument.params = nested;
        let depth_error = error(&plan);

        assert!(depth_error.message.contains("nest"), "{depth_error}");
    }
}

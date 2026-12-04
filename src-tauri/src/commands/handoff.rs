use std::collections::HashMap;

use nodaw_dsp::plan::{PlanEventKind, RenderPlan};

use crate::commands::midi_export::{frame_to_ticks, track_channels, MIDI_PPQ};

#[derive(Clone, Debug, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HandoffMarker {
    pub name: String,
    pub frame: u64,
    pub end_frame: u64,
}

#[derive(Clone, Debug, PartialEq)]
pub struct HandoffNote {
    pub track: String,
    pub channel: u8,
    pub key: u8,
    pub velocity: u8,
    pub start_frame: u64,
    pub end_frame: u64,
}

pub fn handoff_notes(plan: &RenderPlan) -> Vec<HandoffNote> {
    let channels = track_channels(plan);
    let channel_of = |track: &str| {
        plan.tracks
            .iter()
            .position(|candidate| candidate.id == track)
            .map(|index| channels[index])
            .unwrap_or(0)
    };
    let mut open: HashMap<(String, u64), (u8, u8, u64)> = HashMap::new();
    let mut notes: Vec<HandoffNote> = Vec::new();

    for event in &plan.events {
        match &event.kind {
            PlanEventKind::NoteOn {
                track,
                id,
                pitch,
                velocity,
                ..
            } => {
                open.insert((track.clone(), *id), (*pitch, *velocity, event.frame));
            }
            PlanEventKind::NoteOff { track, id, .. } => {
                if let Some((key, velocity, start)) = open.remove(&(track.clone(), *id)) {
                    notes.push(HandoffNote {
                        track: track.clone(),
                        channel: channel_of(track),
                        key,
                        velocity,
                        start_frame: start,
                        end_frame: event.frame,
                    });
                }
            }
            _ => {}
        }
    }

    for ((track, _), (key, velocity, start)) in open {
        notes.push(HandoffNote {
            track: track.clone(),
            channel: channel_of(&track),
            key,
            velocity,
            start_frame: start,
            end_frame: plan.duration_frames.max(start),
        });
    }

    notes.sort_by(|left, right| {
        left.track
            .cmp(&right.track)
            .then(left.start_frame.cmp(&right.start_frame))
    });

    notes
}

pub fn frame_to_beats(plan: &RenderPlan, frame: u64) -> f64 {
    frame_to_ticks(plan, frame) as f64 / f64::from(MIDI_PPQ)
}

pub fn frame_to_seconds(frame: u64) -> f64 {
    frame as f64 / f64::from(nodaw_dsp::plan::INTERNAL_SAMPLE_RATE)
}

pub fn project_beats(plan: &RenderPlan) -> f64 {
    frame_to_beats(plan, plan.duration_frames)
}

pub fn tempo_points(plan: &RenderPlan) -> Vec<(u64, f64)> {
    let mut points = vec![(0u64, plan.tempo_map.bpm)];

    for change in &plan.tempo_map.changes {
        if change.frame == 0 {
            if change.bpm > 0.0 && change.bpm.is_finite() {
                points[0].1 = change.bpm;
            }

            continue;
        }

        if change.bpm <= 0.0 || !change.bpm.is_finite() {
            continue;
        }

        points.push((change.frame, change.bpm));
    }

    points.sort_by_key(|(frame, _)| *frame);

    points
}

pub fn has_tempo_changes(plan: &RenderPlan) -> bool {
    plan.tempo_map
        .changes
        .iter()
        .any(|change| change.frame > 0 && change.bpm > 0.0 && change.bpm.is_finite())
}

pub fn warp_points(plan: &RenderPlan) -> Vec<(f64, f64)> {
    let mut points = vec![(0.0, 0.0)];

    for (frame, _) in tempo_points(plan) {
        if frame > 0 {
            points.push((frame_to_beats(plan, frame), frame_to_seconds(frame)));
        }
    }

    points.push((project_beats(plan), frame_to_seconds(plan.duration_frames)));

    points
}

pub fn stem_warp_points(plan: &RenderPlan, end_frame: u64) -> Vec<(f64, f64)> {
    let mut points = warp_points(plan);

    if end_frame > plan.duration_frames {
        points.push((frame_to_beats(plan, end_frame), frame_to_seconds(end_frame)));
    }

    points
}

pub fn track_bus_id<'a>(
    plan: &'a RenderPlan,
    track: &'a nodaw_dsp::plan::TrackPlan,
) -> Option<&'a str> {
    plan.buses
        .iter()
        .find(|bus| bus.id == track.bus)
        .map(|bus| bus.id.as_str())
}

pub fn linear_volume(gain_db: f32) -> f64 {
    10f64.powf(f64::from(gain_db) / 20.0)
}

pub fn normalized_pan(pan: f32) -> f64 {
    (f64::from(pan) + 1.0) / 2.0
}

pub fn escape_xml(value: &str) -> String {
    value
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

pub struct IdGen {
    next: u32,
}

impl IdGen {
    pub fn new() -> Self {
        Self { next: 0 }
    }

    pub fn next(&mut self) -> String {
        let id = format!("id{}", self.next);

        self.next += 1;

        id
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pairs_note_on_off_by_id_and_keeps_channels() {
        let plan = nodaw_dsp::testing::fixture_plan();
        let notes = handoff_notes(&plan);

        assert!(!notes.is_empty());

        for note in &notes {
            assert!(note.end_frame >= note.start_frame);
            assert!(plan.tracks.iter().any(|track| track.id == note.track));
        }

        let channels = track_channels(&plan);

        for note in &notes {
            let index = plan
                .tracks
                .iter()
                .position(|track| track.id == note.track)
                .expect("track");

            assert_eq!(note.channel, channels[index]);
        }
    }

    #[test]
    fn mixer_values_convert_to_the_dawproject_units() {
        assert!((linear_volume(0.0) - 1.0).abs() < 1.0e-9);
        assert!((linear_volume(-6.0) - 0.501_187).abs() < 1.0e-4);
        assert!((normalized_pan(0.0) - 0.5).abs() < 1.0e-9);
        assert!((normalized_pan(-1.0) - 0.0).abs() < 1.0e-9);
        assert!((normalized_pan(1.0) - 1.0).abs() < 1.0e-9);
    }

    #[test]
    fn closes_a_note_still_sounding_at_the_plan_end() {
        use nodaw_dsp::plan::{PlanEvent, PlanEventKind};

        let mut plan = nodaw_dsp::testing::fixture_plan();

        plan.events = vec![PlanEvent {
            frame: 1_000,
            kind: PlanEventKind::NoteOn {
                track: "pad".into(),
                id: 7,
                pitch: 60,
                velocity: 90,
                articulation: None,
                glide: false,
            },
        }];
        plan.duration_frames = 48_000;

        let notes = handoff_notes(&plan);

        assert_eq!(notes.len(), 1);
        assert_eq!(notes[0].start_frame, 1_000);
        assert_eq!(notes[0].end_frame, 48_000);
    }

    #[test]
    fn tempo_segments_drive_warp_points() {
        let mut plan = nodaw_dsp::testing::fixture_plan();

        plan.tempo_map = nodaw_dsp::plan::TempoMap {
            bpm: 120.0,
            changes: vec![
                nodaw_dsp::plan::TempoChange {
                    frame: 0,
                    bpm: 120.0,
                },
                nodaw_dsp::plan::TempoChange {
                    frame: 48_000,
                    bpm: 60.0,
                },
            ],
            meters: None,
        };
        plan.duration_frames = 96_000;

        assert!(has_tempo_changes(&plan));
        assert_eq!(tempo_points(&plan), vec![(0, 120.0), (48_000, 60.0)]);

        let warps = warp_points(&plan);

        assert_eq!(warps[0], (0.0, 0.0));
        assert!((warps[1].0 - 2.0).abs() < 1.0e-9 && (warps[1].1 - 1.0).abs() < 1.0e-9);
        assert!((warps[2].0 - 3.0).abs() < 1.0e-9 && (warps[2].1 - 2.0).abs() < 1.0e-9);
    }

    #[test]
    fn a_constant_tempo_map_reports_no_changes() {
        let mut plan = nodaw_dsp::testing::fixture_plan();

        plan.tempo_map = nodaw_dsp::plan::TempoMap {
            bpm: 120.0,
            changes: vec![nodaw_dsp::plan::TempoChange {
                frame: 0,
                bpm: 120.0,
            }],
            meters: None,
        };

        assert!(!has_tempo_changes(&plan));
        assert_eq!(tempo_points(&plan), vec![(0, 120.0)]);
    }

    #[test]
    fn track_bus_lookup_uses_the_plan_buses() {
        let plan = nodaw_dsp::testing::fixture_plan();
        let track = plan
            .tracks
            .iter()
            .find(|track| plan.buses.iter().any(|bus| bus.id == track.bus))
            .expect("bused track");

        assert_eq!(track_bus_id(&plan, track), Some(track.bus.as_str()));
    }
}

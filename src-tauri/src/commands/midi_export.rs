use std::collections::HashMap;
use std::path::Path;
use std::sync::Mutex;

use midly::num::{u14, u15, u24, u28, u4, u7};
use midly::{Format, Header, MetaMessage, MidiMessage, Smf, Timing, TrackEvent, TrackEventKind};
use nodaw_dsp::plan::{PlanEventKind, RenderPlan};
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::filesystem::atomic_write;
use crate::security::error::CommandError;
use crate::security::path_guard::PathGuard;

pub const MIDI_PPQ: u16 = 480;
const DRUM_CHANNEL: u8 = 9;
const DRUMS_BUS: &str = "drums";
const BEND_RANGE_SEMITONES: f32 = 2.0;
const EVENT_ORDER_NOTE_OFF: u8 = 0;
const EVENT_ORDER_NOTE_ON: u8 = 1;
const EVENT_ORDER_CONTROL: u8 = 2;
const EVENT_ORDER_RPN: u8 = 3;
const EVENT_ORDER_PITCH_BEND: u8 = 4;
const DEFAULT_MIDI_NAME: &str = "song.mid";
const MAX_META_TEXT_CHARS: usize = 256;

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MidiMarker {
    pub name: String,
    pub frame: u64,
}

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MidiTimeSignature {
    pub numerator: u8,
    pub denominator: u8,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExportMidiRequest {
    pub plan: RenderPlan,
    #[serde(default)]
    pub markers: Vec<MidiMarker>,
    #[serde(default)]
    pub time_signature: Option<MidiTimeSignature>,
    #[serde(default)]
    pub suggested_name: Option<String>,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub copyright: Option<String>,
}

#[derive(Debug, Default)]
pub struct MidiCredits<'a> {
    pub title: Option<&'a str>,
    pub copyright: Option<&'a str>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportMidiResult {
    pub path: String,
    pub bytes: u32,
    pub tracks: usize,
    pub markers: usize,
}

fn lock_error(_: std::sync::PoisonError<std::sync::MutexGuard<'_, PathGuard>>) -> CommandError {
    CommandError::service("path guard lock is poisoned")
}

pub(crate) fn frame_to_ticks(plan: &RenderPlan, frame: u64) -> u64 {
    let rate = plan.sample_rate as f64;
    let mut ticks = 0.0f64;
    let mut last_frame = 0u64;
    let mut bpm = plan.tempo_map.bpm;

    for change in &plan.tempo_map.changes {
        if change.frame == 0 {
            bpm = change.bpm;

            continue;
        }

        if change.frame >= frame {
            break;
        }

        ticks += (change.frame - last_frame) as f64 / rate * bpm / 60.0 * MIDI_PPQ as f64;
        last_frame = change.frame;
        bpm = change.bpm;
    }

    ticks += (frame.saturating_sub(last_frame)) as f64 / rate * bpm / 60.0 * MIDI_PPQ as f64;

    ticks.round() as u64
}

fn delta_u28(previous: u64, next: u64) -> u28 {
    u28::new(next.saturating_sub(previous).min(0x0FFF_FFFF) as u32)
}

fn event_tick(plan: &RenderPlan, frame: u64) -> u64 {
    frame_to_ticks(plan, frame)
}

fn is_drum_track(track: &nodaw_dsp::plan::TrackPlan) -> bool {
    let kind = track.instrument.kind.to_ascii_lowercase();

    track.bus == DRUMS_BUS || kind.starts_with("kit") || kind.contains("drum")
}

pub(crate) fn track_channels(plan: &RenderPlan) -> Vec<u8> {
    let mut channels = Vec::with_capacity(plan.tracks.len());
    let mut next = 0u8;

    for track in &plan.tracks {
        if is_drum_track(track) {
            channels.push(DRUM_CHANNEL);
        } else {
            if next == DRUM_CHANNEL {
                next += 1;
            }

            channels.push(next);
            next = (next + 1) % 16;
        }
    }

    channels
}

fn same_pitch_hand_offs(plan: &RenderPlan, track_id: &str) -> HashMap<u64, u64> {
    let mut sounding: HashMap<u8, u64> = HashMap::new();
    let mut early = HashMap::new();

    for event in &plan.events {
        match &event.kind {
            PlanEventKind::NoteOn {
                track, id, pitch, ..
            } if track == track_id => {
                if let Some(previous) = sounding.insert(*pitch, *id) {
                    early.insert(previous, event.frame);
                }
            }
            PlanEventKind::NoteOff {
                track, id, pitch, ..
            } if track == track_id && sounding.get(pitch) == Some(id) => {
                sounding.remove(pitch);
            }
            _ => {}
        }
    }

    early
}

pub(crate) fn track_events(
    plan: &RenderPlan,
    track_id: &str,
    channel: u4,
) -> Vec<(u64, u8, TrackEventKind<'static>)> {
    let mut events: Vec<(u64, u8, TrackEventKind)> = Vec::new();
    let mut bend_declared = false;
    let early_offs = same_pitch_hand_offs(plan, track_id);

    for event in &plan.events {
        if event.kind.track() != track_id {
            continue;
        }

        let frame = match &event.kind {
            PlanEventKind::NoteOff { id, .. } => early_offs.get(id).copied().unwrap_or(event.frame),
            _ => event.frame,
        };
        let tick = event_tick(plan, frame);
        let (order, kind) = match &event.kind {
            PlanEventKind::NoteOn {
                pitch, velocity, ..
            } => (
                EVENT_ORDER_NOTE_ON,
                TrackEventKind::Midi {
                    channel,
                    message: MidiMessage::NoteOn {
                        key: u7::new(*pitch & 0x7F),
                        vel: u7::new((*velocity).clamp(1, 127)),
                    },
                },
            ),
            PlanEventKind::NoteOff { pitch, .. } => (
                EVENT_ORDER_NOTE_OFF,
                TrackEventKind::Midi {
                    channel,
                    message: MidiMessage::NoteOff {
                        key: u7::new(*pitch & 0x7F),
                        vel: u7::new(0),
                    },
                },
            ),
            PlanEventKind::Control {
                controller, value, ..
            } => (
                EVENT_ORDER_CONTROL,
                TrackEventKind::Midi {
                    channel,
                    message: MidiMessage::Controller {
                        controller: u7::new(*controller & 0x7F),
                        value: u7::new(*value & 0x7F),
                    },
                },
            ),
            PlanEventKind::PitchBend { semitones, .. } => {
                let normalized = (semitones / BEND_RANGE_SEMITONES).clamp(-1.0, 1.0);
                let bend = (8192.0 + normalized * 8191.0).round().clamp(0.0, 16383.0) as u16;

                if !bend_declared {
                    bend_declared = true;
                    for (controller, value) in
                        [(101u8, 0u8), (100, 0), (6, BEND_RANGE_SEMITONES as u8)]
                    {
                        events.push((
                            tick,
                            EVENT_ORDER_RPN,
                            TrackEventKind::Midi {
                                channel,
                                message: MidiMessage::Controller {
                                    controller: u7::new(controller),
                                    value: u7::new(value),
                                },
                            },
                        ));
                    }
                }

                (
                    EVENT_ORDER_PITCH_BEND,
                    TrackEventKind::Midi {
                        channel,
                        message: MidiMessage::PitchBend {
                            bend: midly::PitchBend(u14::new(bend)),
                        },
                    },
                )
            }
            PlanEventKind::Midi {
                status,
                data1,
                data2,
                ..
            } => {
                if status & 0x0F != 0 {
                    continue;
                }

                let Some((order, message)) = raw_message(*status, *data1, *data2) else {
                    continue;
                };

                (order, TrackEventKind::Midi { channel, message })
            }
        };

        events.push((tick, order, kind));
    }

    events.sort_by_key(|(tick, order, _)| (*tick, *order));
    events
}

fn raw_message(status: u8, data1: u8, data2: u8) -> Option<(u8, MidiMessage)> {
    let (key, value) = (u7::new(data1 & 0x7F), u7::new(data2 & 0x7F));

    match status & 0xF0 {
        0x80 => Some((
            EVENT_ORDER_NOTE_OFF,
            MidiMessage::NoteOff { key, vel: value },
        )),
        0x90 => Some((EVENT_ORDER_NOTE_ON, MidiMessage::NoteOn { key, vel: value })),
        0xB0 => Some((
            EVENT_ORDER_CONTROL,
            MidiMessage::Controller {
                controller: key,
                value,
            },
        )),
        0xC0 => Some((
            EVENT_ORDER_CONTROL,
            MidiMessage::ProgramChange { program: key },
        )),
        _ => None,
    }
}

pub(crate) fn render_track_midi(
    plan: &RenderPlan,
    track_id: &str,
    channel: u4,
) -> Result<Vec<u8>, String> {
    let mut smf = Smf::new(Header::new(
        Format::SingleTrack,
        Timing::Metrical(u15::new(MIDI_PPQ)),
    ));
    let mut midi_track = Vec::new();

    midi_track.push(TrackEvent {
        delta: u28::new(0),
        kind: TrackEventKind::Meta(MetaMessage::TrackName(track_id.as_bytes())),
    });

    let mut last_tick = 0u64;

    for (tick, _, kind) in track_events(plan, track_id, channel) {
        midi_track.push(TrackEvent {
            delta: delta_u28(last_tick, tick),
            kind,
        });
        last_tick = tick;
    }

    midi_track.push(TrackEvent {
        delta: u28::new(0),
        kind: TrackEventKind::Meta(MetaMessage::EndOfTrack),
    });
    smf.tracks.push(midi_track);

    let mut bytes = Vec::new();

    smf.write_std(&mut bytes)
        .map_err(|error| format!("midi write: {error}"))?;

    Ok(bytes)
}

pub fn render_midi(
    plan: &RenderPlan,
    markers: &[MidiMarker],
    time_signature: Option<MidiTimeSignature>,
    credits: &MidiCredits,
) -> Result<Vec<u8>, String> {
    let mut smf = Smf::new(Header::new(
        Format::Parallel,
        Timing::Metrical(u15::new(MIDI_PPQ)),
    ));
    let meta_text = |value: Option<&str>| {
        value
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(|value| value.chars().take(MAX_META_TEXT_CHARS).collect::<String>())
    };
    let title = meta_text(credits.title).unwrap_or_else(|| "NoDAW".to_owned());
    let copyright = meta_text(credits.copyright);

    let mut conductor: Vec<(u64, TrackEventKind)> = vec![(
        0,
        TrackEventKind::Meta(MetaMessage::TrackName(title.as_bytes())),
    )];

    if let Some(copyright) = copyright.as_deref() {
        conductor.push((
            0,
            TrackEventKind::Meta(MetaMessage::Copyright(copyright.as_bytes())),
        ));
    }

    if plan.tempo_map.bpm > 0.0 && plan.tempo_map.bpm.is_finite() {
        conductor.push((
            0,
            TrackEventKind::Meta(MetaMessage::Tempo(u24::new(
                (60_000_000.0 / plan.tempo_map.bpm)
                    .round()
                    .clamp(1.0, 16_777_215.0) as u32,
            ))),
        ));
    }

    for change in &plan.tempo_map.changes {
        if change.bpm <= 0.0 || !change.bpm.is_finite() {
            continue;
        }

        conductor.push((
            event_tick(plan, change.frame),
            TrackEventKind::Meta(MetaMessage::Tempo(u24::new(
                (60_000_000.0 / change.bpm).round().clamp(1.0, 16_777_215.0) as u32,
            ))),
        ));
    }

    let time_signature = time_signature.unwrap_or(MidiTimeSignature {
        numerator: 4,
        denominator: 4,
    });
    let denominator = time_signature.denominator.max(1);
    let log2 = denominator.trailing_zeros().min(7) as u8;

    conductor.push((
        0,
        TrackEventKind::Meta(MetaMessage::TimeSignature(
            time_signature.numerator.max(1),
            log2,
            24,
            8,
        )),
    ));

    for marker in markers {
        if marker.name.is_empty() {
            continue;
        }

        conductor.push((
            event_tick(plan, marker.frame),
            TrackEventKind::Meta(MetaMessage::Marker(marker.name.as_bytes())),
        ));
    }

    conductor.sort_by_key(|(tick, _)| *tick);

    let mut conductor_track = Vec::with_capacity(conductor.len() + 1);
    let mut last_tick = 0u64;

    for (tick, kind) in conductor {
        conductor_track.push(TrackEvent {
            delta: delta_u28(last_tick, tick),
            kind,
        });
        last_tick = tick;
    }

    conductor_track.push(TrackEvent {
        delta: u28::new(0),
        kind: TrackEventKind::Meta(MetaMessage::EndOfTrack),
    });
    smf.tracks.push(conductor_track);

    let channels = track_channels(plan);

    for (index, track) in plan.tracks.iter().enumerate() {
        let channel = u4::new(channels[index] & 0x0F);
        let events = track_events(plan, &track.id, channel);

        let mut midi_track = Vec::with_capacity(events.len() + 2);
        let name = track.id.as_bytes();

        midi_track.push(TrackEvent {
            delta: u28::new(0),
            kind: TrackEventKind::Meta(MetaMessage::TrackName(name)),
        });

        let mut last_tick = 0u64;

        for (tick, _, kind) in events {
            midi_track.push(TrackEvent {
                delta: delta_u28(last_tick, tick),
                kind,
            });
            last_tick = tick;
        }

        midi_track.push(TrackEvent {
            delta: u28::new(0),
            kind: TrackEventKind::Meta(MetaMessage::EndOfTrack),
        });
        smf.tracks.push(midi_track);
    }

    let mut bytes = Vec::new();

    smf.write_std(&mut bytes)
        .map_err(|error| format!("midi write: {error}"))?;

    Ok(bytes)
}

fn safe_suggested_name(value: Option<String>) -> String {
    let candidate = value
        .as_deref()
        .map(Path::new)
        .and_then(Path::file_name)
        .and_then(|name| name.to_str())
        .filter(|name| !name.is_empty())
        .unwrap_or(DEFAULT_MIDI_NAME);

    if candidate.to_ascii_lowercase().ends_with(".mid") {
        candidate.to_owned()
    } else if let Some(stem) = candidate.rsplit_once('.').map(|(stem, _)| stem) {
        format!("{stem}.mid")
    } else {
        format!("{candidate}.mid")
    }
}

#[tauri::command(rename = "export.midi")]
pub async fn export_midi(
    guard: State<'_, Mutex<PathGuard>>,
    request: ExportMidiRequest,
) -> Result<Option<ExportMidiResult>, CommandError> {
    let picked = rfd::AsyncFileDialog::new()
        .add_filter("MIDI file", &["mid"])
        .set_file_name(safe_suggested_name(request.suggested_name.clone()))
        .save_file()
        .await;
    let Some(file) = picked else {
        return Ok(None);
    };
    let resolved = {
        let mut guard = guard.lock().map_err(lock_error)?;

        guard.register_user_selected_file(file.path().to_path_buf())?
    };

    if !resolved
        .extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| extension.eq_ignore_ascii_case("mid"))
    {
        return Err(CommandError::service("MIDI export requires a .mid file"));
    }

    let credits = MidiCredits {
        title: request.title.as_deref(),
        copyright: request.copyright.as_deref(),
    };
    let bytes = render_midi(
        &request.plan,
        &request.markers,
        request.time_signature,
        &credits,
    )
    .map_err(CommandError::service)?;

    atomic_write(&resolved, &bytes)?;

    Ok(Some(ExportMidiResult {
        path: resolved.to_string_lossy().into_owned(),
        bytes: bytes.len() as u32,
        tracks: request.plan.tracks.len(),
        markers: request.markers.len(),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use midly::TrackEventKind;

    fn markers() -> Vec<MidiMarker> {
        vec![
            MidiMarker {
                name: "intro#1".into(),
                frame: 0,
            },
            MidiMarker {
                name: "A#1".into(),
                frame: 48_000,
            },
        ]
    }

    #[test]
    fn writes_a_format_1_file_with_a_conductor_track() {
        let plan = nodaw_dsp::testing::fixture_plan();
        let bytes = render_midi(&plan, &markers(), None, &MidiCredits::default()).expect("midi");
        let smf = Smf::parse(&bytes).expect("parse");

        assert_eq!(smf.header.format, Format::Parallel);
        assert_eq!(smf.header.timing, Timing::Metrical(u15::new(MIDI_PPQ)));
        assert_eq!(smf.tracks.len(), plan.tracks.len() + 1);

        let conductor = &smf.tracks[0];
        let kinds: Vec<&TrackEventKind> = conductor.iter().map(|event| &event.kind).collect();

        assert!(kinds
            .iter()
            .any(|kind| matches!(kind, TrackEventKind::Meta(MetaMessage::TrackName(_)))));
        assert!(kinds
            .iter()
            .any(|kind| matches!(kind, TrackEventKind::Meta(MetaMessage::Tempo(_)))));
        assert!(kinds.iter().any(|kind| matches!(
            kind,
            TrackEventKind::Meta(MetaMessage::TimeSignature(4, 2, 24, 8))
        )));

        let marker_names: Vec<String> = kinds
            .iter()
            .filter_map(|kind| match kind {
                TrackEventKind::Meta(MetaMessage::Marker(name)) => {
                    Some(String::from_utf8_lossy(name).into_owned())
                }
                _ => None,
            })
            .collect();

        assert_eq!(marker_names, vec!["intro#1", "A#1"]);
    }

    #[test]
    fn names_the_conductor_track_after_the_song_and_carries_its_copyright() {
        let plan = nodaw_dsp::testing::fixture_plan();
        let credits = MidiCredits {
            title: Some("Northern Lights"),
            copyright: Some("© 2026 Ada Veter"),
        };
        let bytes = render_midi(&plan, &[], None, &credits).expect("midi");
        let smf = Smf::parse(&bytes).expect("parse");
        let texts: Vec<String> = smf.tracks[0]
            .iter()
            .filter_map(|event| match event.kind {
                TrackEventKind::Meta(
                    MetaMessage::TrackName(text) | MetaMessage::Copyright(text),
                ) => Some(String::from_utf8_lossy(text).into_owned()),
                _ => None,
            })
            .collect();

        assert_eq!(texts, vec!["Northern Lights", "© 2026 Ada Veter"]);
    }

    #[test]
    fn carries_notes_controllers_and_pitch_bend_on_track_tracks() {
        let plan = nodaw_dsp::testing::fixture_plan();
        let bytes = render_midi(&plan, &[], None, &MidiCredits::default()).expect("midi");
        let smf = Smf::parse(&bytes).expect("parse");
        let mut notes = 0usize;
        let mut controllers = 0usize;
        let mut bends = 0usize;

        for (index, track) in smf.tracks.iter().skip(1).enumerate() {
            let id = &plan.tracks[index].id;
            let name = track.iter().find_map(|event| match &event.kind {
                TrackEventKind::Meta(MetaMessage::TrackName(name)) => {
                    Some(String::from_utf8_lossy(name).into_owned())
                }
                _ => None,
            });

            assert_eq!(name.as_deref(), Some(id.as_str()));

            for event in track {
                if let TrackEventKind::Midi { message, .. } = &event.kind {
                    match message {
                        MidiMessage::NoteOn { .. } => notes += 1,
                        MidiMessage::Controller { .. } => controllers += 1,
                        MidiMessage::PitchBend { .. } => bends += 1,
                        _ => {}
                    }
                }
            }
        }

        let expected_notes = plan
            .events
            .iter()
            .filter(|event| matches!(event.kind, PlanEventKind::NoteOn { .. }))
            .count();

        assert_eq!(notes, expected_notes);
        assert!(controllers > 0, "the fixture has CC64/CC11 events");
        assert!(bends > 0, "the fixture has pitch-bend events");
    }

    #[test]
    fn tempo_changes_map_to_ticks_through_the_tempo_map() {
        let mut plan = nodaw_dsp::testing::fixture_plan();

        plan.tempo_map = nodaw_dsp::plan::TempoMap {
            bpm: 120.0,
            changes: vec![tempo_change(48_000, 60.0)],
            meters: None,
        };

        assert_eq!(frame_to_ticks(&plan, 48_000), 960);
        assert_eq!(frame_to_ticks(&plan, 96_000), 1_440);
    }

    fn tempo_change(frame: u64, bpm: f64) -> nodaw_dsp::plan::TempoChange {
        nodaw_dsp::plan::TempoChange { frame, bpm }
    }

    #[test]
    fn note_off_sorts_before_note_on_at_the_same_tick() {
        use nodaw_dsp::plan::{PlanEvent, PlanEventKind};

        let mut plan = nodaw_dsp::testing::fixture_plan();

        plan.events = vec![
            PlanEvent {
                frame: 0,
                kind: PlanEventKind::NoteOn {
                    track: "pad".into(),
                    id: 1,
                    pitch: 60,
                    velocity: 100,
                    articulation: None,
                    glide: false,
                },
            },
            PlanEvent {
                frame: 0,
                kind: PlanEventKind::NoteOff {
                    track: "pad".into(),
                    id: 1,
                    pitch: 60,
                },
            },
        ];
        let bytes = render_midi(&plan, &[], None, &MidiCredits::default()).expect("midi");
        let smf = Smf::parse(&bytes).expect("parse");
        let pad = smf
            .tracks
            .iter()
            .skip(1)
            .find(|track| {
                track.iter().any(|event| {
                    matches!(&event.kind, TrackEventKind::Meta(MetaMessage::TrackName(name)) if *name == b"pad")
                })
            })
            .expect("pad track");
        let messages: Vec<&MidiMessage> = pad
            .iter()
            .filter_map(|event| match &event.kind {
                TrackEventKind::Midi { message, .. } => Some(message),
                _ => None,
            })
            .collect();

        assert!(matches!(messages[0], MidiMessage::NoteOff { .. }));
        assert!(matches!(messages[1], MidiMessage::NoteOn { .. }));
    }

    #[test]
    fn a_same_pitch_legato_hands_over_at_the_second_note_on() {
        use nodaw_dsp::plan::{Articulation, PlanEvent, PlanEventKind};

        let note = |frame: u64, id: u64, on: bool| PlanEvent {
            frame,
            kind: if on {
                PlanEventKind::NoteOn {
                    track: "pad".into(),
                    id,
                    pitch: 60,
                    velocity: 100,
                    articulation: (id == 2).then_some(Articulation::Legato),
                    glide: false,
                }
            } else {
                PlanEventKind::NoteOff {
                    track: "pad".into(),
                    id,
                    pitch: 60,
                }
            },
        };
        let mut plan = nodaw_dsp::testing::fixture_plan();

        plan.events = vec![
            note(0, 1, true),
            note(24_000, 2, true),
            note(24_384, 1, false),
            note(48_000, 2, false),
        ];

        let bytes = render_midi(&plan, &[], None, &MidiCredits::default()).expect("midi");
        let smf = Smf::parse(&bytes).expect("parse");
        let pad = smf
            .tracks
            .iter()
            .skip(1)
            .find(|track| {
                track.iter().any(|event| {
                    matches!(&event.kind, TrackEventKind::Meta(MetaMessage::TrackName(name)) if *name == b"pad")
                })
            })
            .expect("pad track");
        let mut tick = 0u32;
        let notes: Vec<(u32, bool)> = pad
            .iter()
            .filter_map(|event| {
                tick += event.delta.as_int();

                match &event.kind {
                    TrackEventKind::Midi {
                        message: MidiMessage::NoteOn { .. },
                        ..
                    } => Some((tick, true)),
                    TrackEventKind::Midi {
                        message: MidiMessage::NoteOff { .. },
                        ..
                    } => Some((tick, false)),
                    _ => None,
                }
            })
            .collect();
        let second_on = frame_to_ticks(&plan, 24_000) as u32;
        let second_off = frame_to_ticks(&plan, 48_000) as u32;

        assert_eq!(
            notes,
            vec![
                (0, true),
                (second_on, false),
                (second_on, true),
                (second_off, false)
            ]
        );
    }

    #[test]
    fn the_first_bend_declares_the_two_semitone_sensitivity() {
        let plan = nodaw_dsp::testing::fixture_plan();
        let bytes = render_midi(&plan, &[], None, &MidiCredits::default()).expect("midi");
        let smf = Smf::parse(&bytes).expect("parse");
        let lead = smf
            .tracks
            .iter()
            .skip(1)
            .find(|track| {
                track.iter().any(|event| {
                    matches!(&event.kind, TrackEventKind::Meta(MetaMessage::TrackName(name)) if *name == b"lead")
                })
            })
            .expect("lead track");
        let controllers: Vec<u8> = lead
            .iter()
            .filter_map(|event| match &event.kind {
                TrackEventKind::Midi {
                    message: MidiMessage::Controller { controller, .. },
                    ..
                } => Some(controller.as_int()),
                _ => None,
            })
            .collect();

        let rpn_index = controllers
            .windows(3)
            .position(|window| window == [101, 100, 6])
            .expect("pitch-bend RPN");

        assert_eq!(controllers[rpn_index + 2], 6);

        let bend_index = lead.iter().position(|event| {
            matches!(
                &event.kind,
                TrackEventKind::Midi {
                    message: MidiMessage::PitchBend { .. },
                    ..
                }
            )
        });

        let controller_events_before = lead
            .iter()
            .take(bend_index.expect("bend"))
            .filter(|event| {
                matches!(
                    &event.kind,
                    TrackEventKind::Midi {
                        message: MidiMessage::Controller { .. },
                        ..
                    }
                )
            })
            .count();

        assert!(controller_events_before >= 3);
    }

    #[test]
    fn articulation_switches_keep_to_the_tracks_channel() {
        let mut plan = nodaw_dsp::testing::fixture_plan();
        let track = plan.tracks[0].id.clone();
        let raw = |status: u8| nodaw_dsp::plan::PlanEvent {
            frame: 0,
            kind: PlanEventKind::Midi {
                track: track.clone(),
                status,
                data1: 24,
                data2: 100,
            },
        };

        plan.events.insert(0, raw(0x90));
        plan.events.insert(1, raw(0xc1));

        let channel = u4::new(5);
        let switches: Vec<(u8, bool)> = track_events(&plan, &track, channel)
            .into_iter()
            .filter_map(|(_, _, kind)| match kind {
                TrackEventKind::Midi {
                    channel,
                    message: MidiMessage::NoteOn { key, .. },
                } if key.as_int() == 24 => Some((channel.as_int(), false)),
                TrackEventKind::Midi {
                    channel,
                    message: MidiMessage::ProgramChange { .. },
                } => Some((channel.as_int(), true)),
                _ => None,
            })
            .collect();

        assert_eq!(switches, vec![(5, false)]);
    }

    #[test]
    fn drums_play_on_the_general_midi_drum_channel_whatever_kit_plays_them() {
        let mut plan = nodaw_dsp::testing::fixture_plan();
        let first = &mut plan.tracks[0];

        first.instrument.kind = "sfizz".into();
        first.bus = DRUMS_BUS.into();

        assert_eq!(track_channels(&plan)[0], DRUM_CHANNEL);
    }

    #[test]
    fn sanitises_the_suggested_name() {
        assert_eq!(safe_suggested_name(None), "song.mid");
        assert_eq!(safe_suggested_name(Some("../evil".into())), "evil.mid");
        assert_eq!(
            safe_suggested_name(Some("Forest theme".into())),
            "Forest theme.mid"
        );
    }
}

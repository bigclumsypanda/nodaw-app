use std::path::PathBuf;

use midly::{Smf, TrackEventKind};
use nodaw_dsp::traits::EngineFactories;

use super::*;
use crate::commands::handoff::HandoffMarker;
use crate::commands::midi_export::MidiTimeSignature;

fn temp_dir(tag: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("nodaw-reaper-{tag}-{}", std::process::id()));

    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).expect("temp dir");

    dir
}

fn request() -> ExportReaperRequest {
    ExportReaperRequest {
        plan: nodaw_dsp::testing::fixture_plan(),
        markers: vec![
            HandoffMarker {
                name: "intro#1".into(),
                frame: 0,
                end_frame: 48_000,
            },
            HandoffMarker {
                name: "A#1".into(),
                frame: 48_000,
                end_frame: 96_000,
            },
        ],
        time_signature: Some(MidiTimeSignature {
            numerator: 3,
            denominator: 4,
        }),
        suggested_name: Some("Fixture Song".into()),
        credits: None,
    }
}

#[test]
fn writes_an_rpp_with_tracks_items_and_markers() {
    let dir = temp_dir("project");
    let request = request();
    let result =
        build_reaper_project(&request, EngineFactories::default(), &dir).expect("reaper project");
    let project = std::fs::read_to_string(&result.project_path).expect("rpp");

    assert!(project.starts_with("<REAPER_PROJECT 0.1 \"7.0\""));
    assert!(project.contains("  TEMPO 120.000000 3 4\n"), "{project}");
    assert_eq!(result.midi_files, request.plan.tracks.len());

    let track_count = project.matches("  <TRACK\n").count();

    assert_eq!(
        track_count,
        request.plan.tracks.len() + request.plan.buses.len() + 1
    );

    let item_count = project.matches("    <ITEM\n").count();

    assert_eq!(
        item_count,
        request.plan.tracks.len() * 2 + request.plan.buses.len() + 1
    );

    let mut referenced = 0usize;

    for line in project
        .lines()
        .filter(|line| line.trim_start().starts_with("FILE "))
    {
        let file = line.trim().trim_start_matches("FILE ").trim_matches('"');

        assert!(
            dir.join(file).exists(),
            "referenced file `{file}` is missing"
        );
        referenced += 1;
    }

    assert_eq!(referenced, item_count);

    assert!(
        project.contains("  MARKER 1 0.000000 \"intro#1\" 1 0 1 B {"),
        "{project}"
    );
    assert!(
        project.contains("  MARKER 1 1.000000 \"\" 1\n"),
        "{project}"
    );
    assert!(
        project.contains("  MARKER 2 1.000000 \"A#1\" 1 0 1 B {"),
        "{project}"
    );
    assert!(
        project.contains("  MARKER 2 2.000000 \"\" 1\n"),
        "{project}"
    );

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn midi_files_contain_the_track_notes() {
    let dir = temp_dir("midi");
    let request = request();
    let result =
        build_reaper_project(&request, EngineFactories::default(), &dir).expect("reaper project");
    let midi_dir = dir.join("midi");
    let mut total_notes = 0usize;

    for entry in std::fs::read_dir(&midi_dir).expect("midi dir") {
        let entry = entry.expect("entry");
        let bytes = std::fs::read(entry.path()).expect("midi bytes");
        let smf = Smf::parse(&bytes).expect("midi parse");
        let notes = smf
            .tracks
            .iter()
            .flat_map(|track| track.iter())
            .filter(|event| matches!(event.kind, TrackEventKind::Midi { .. }))
            .count();

        total_notes += notes;
    }

    assert!(total_notes > 0, "no notes in the MIDI files");
    assert!(result.stems > 0);

    let _ = std::fs::remove_dir_all(&dir);
}

struct ParsedItem {
    muted: bool,
    file: Option<String>,
}

struct ParsedTrack {
    muted: bool,
    volume: f32,
    items: Vec<ParsedItem>,
}

fn parse_rpp(project: &str) -> Vec<ParsedTrack> {
    let mut tracks = Vec::new();
    let mut current: Option<ParsedTrack> = None;
    let mut item: Option<ParsedItem> = None;
    let mut wave_source = false;

    for line in project.lines() {
        let trimmed = line.trim();

        if trimmed == "<TRACK" {
            current = Some(ParsedTrack {
                muted: false,
                volume: 1.0,
                items: Vec::new(),
            });

            continue;
        }

        if trimmed == ">" {
            if let Some(finished) = item.take() {
                if let Some(track) = current.as_mut() {
                    track.items.push(finished);
                }
            } else if let Some(track) = current.take() {
                tracks.push(track);
            }

            continue;
        }

        if trimmed == "<ITEM" {
            item = Some(ParsedItem {
                muted: false,
                file: None,
            });

            continue;
        }

        if trimmed.starts_with("<SOURCE ") {
            wave_source = trimmed.contains("WAVE");

            continue;
        }

        if let Some(rest) = trimmed.strip_prefix("FILE ") {
            if wave_source {
                if let Some(item) = item.as_mut() {
                    item.file = Some(rest.trim_matches('"').to_string());
                }

                wave_source = false;
            }

            continue;
        }

        if let Some(item) = item.as_mut() {
            if let Some(rest) = trimmed.strip_prefix("MUTE ") {
                item.muted = rest.starts_with('1');
            }
        } else if let Some(track) = current.as_mut() {
            if let Some(rest) = trimmed.strip_prefix("MUTESOLO ") {
                track.muted = rest.starts_with('1');
            } else if let Some(rest) = trimmed.strip_prefix("VOLPAN ") {
                track.volume = rest
                    .split_whitespace()
                    .next()
                    .and_then(|value| value.parse().ok())
                    .unwrap_or(1.0);
            }
        }
    }

    tracks
}

#[test]
fn unmuted_items_sum_to_the_premaster_reference() {
    let dir = temp_dir("sum");
    let mut request = request();
    request.plan.buses[0].gain_db = -6.0;
    let result =
        build_reaper_project(&request, EngineFactories::default(), &dir).expect("reaper project");
    let project = std::fs::read_to_string(&result.project_path).expect("rpp");
    let tracks = parse_rpp(&project);
    let mut sum: Option<Vec<f32>> = None;
    let mut playing = 0usize;

    for track in &tracks {
        if track.muted {
            continue;
        }

        for item in &track.items {
            let Some(file) = item.file.as_deref() else {
                continue;
            };

            if item.muted {
                continue;
            }

            playing += 1;

            let samples: Vec<f32> = read_wav_i24(&std::fs::read(dir.join(file)).expect("stem"))
                .iter()
                .map(|sample| sample * track.volume)
                .collect();
            let mut current = sum.take().unwrap_or_default();

            if current.is_empty() {
                current = samples;
            } else {
                assert_eq!(current.len(), samples.len());

                for (left, right) in current.iter_mut().zip(&samples) {
                    *left += right;
                }
            }

            sum = Some(current);
        }
    }

    assert_eq!(playing, request.plan.buses.len());

    let summed = sum.expect("playing audio");
    let premaster =
        read_wav_i24(&std::fs::read(dir.join("stems/premaster.wav")).expect("premaster"));

    assert_eq!(summed.len(), premaster.len());

    let rms = |samples: &[f32]| {
        (samples.iter().map(|sample| sample * sample).sum::<f32>() / samples.len() as f32).sqrt()
    };
    let summed_rms = rms(&summed);
    let premaster_rms = rms(&premaster);

    assert!(premaster_rms > 0.0);
    assert!(
        (summed_rms - premaster_rms).abs() / premaster_rms < 0.01,
        "playing items {summed_rms} vs premaster {premaster_rms}"
    );

    let residual: Vec<f32> = summed
        .iter()
        .zip(&premaster)
        .map(|(left, right)| left - right)
        .collect();
    let residual_rms = rms(&residual);

    assert!(
        residual_rms / premaster_rms < 0.01,
        "playing items differ from the premaster: residual {residual_rms} vs {premaster_rms}"
    );

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn tempo_changes_use_the_master_tempo_envelope() {
    let dir = temp_dir("tempo");
    let mut changing = request();

    changing.plan.tempo_map = nodaw_dsp::plan::TempoMap {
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

    let result =
        build_reaper_project(&changing, EngineFactories::default(), &dir).expect("reaper project");
    let project = std::fs::read_to_string(&result.project_path).expect("rpp");

    assert!(project.contains("  <TEMPOENVEX\n"), "{project}");
    assert!(
        project.contains("    PT 0.000000 120.000000 1\n"),
        "{project}"
    );
    assert!(
        project.contains("    PT 1.000000 60.000000 1\n"),
        "{project}"
    );
    assert_eq!(
        project.matches("\n  TEMPO ").count(),
        1,
        "one head TEMPO line"
    );

    let plain = temp_dir("tempo-plain");
    let result = build_reaper_project(&request(), EngineFactories::default(), &plain)
        .expect("reaper project");
    let project = std::fs::read_to_string(&result.project_path).expect("rpp");

    assert!(!project.contains("TEMPOENVEX"), "{project}");

    let _ = std::fs::remove_dir_all(&dir);
    let _ = std::fs::remove_dir_all(&plain);
}

fn read_wav_i24(bytes: &[u8]) -> Vec<f32> {
    let data = bytes
        .windows(4)
        .position(|window| window == b"data")
        .expect("data chunk")
        + 8;

    bytes[data..]
        .chunks_exact(3)
        .map(|chunk| {
            let raw = i32::from(chunk[0]) | i32::from(chunk[1]) << 8 | i32::from(chunk[2]) << 16;
            let signed = if raw & 0x80_0000 != 0 {
                raw - 0x100_0000
            } else {
                raw
            };

            signed as f32 / 8_388_607.0
        })
        .collect()
}

#[test]
fn rejects_a_plan_without_duration() {
    let mut request = request();

    request.plan.duration_frames = 0;

    let dir = temp_dir("empty");
    let error =
        build_reaper_project(&request, EngineFactories::default(), &dir).expect_err("no duration");

    assert!(error.contains("no duration"), "{error}");

    let _ = std::fs::remove_dir_all(&dir);
}

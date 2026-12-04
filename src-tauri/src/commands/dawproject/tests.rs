use std::io::Read;

use nodaw_dsp::traits::EngineFactories;

use super::*;
use crate::commands::handoff::HandoffMarker;
use crate::commands::midi_export::MidiTimeSignature;

struct Scratch(tempfile::TempDir);

impl std::ops::Deref for Scratch {
    type Target = std::path::Path;

    fn deref(&self) -> &std::path::Path {
        self.0.path()
    }
}

impl AsRef<std::path::Path> for Scratch {
    fn as_ref(&self) -> &std::path::Path {
        self.0.path()
    }
}

fn temp_dir(tag: &str) -> Scratch {
    Scratch(
        tempfile::Builder::new()
            .prefix(&format!("nodaw-dawproject-{tag}-"))
            .tempdir()
            .expect("temp dir"),
    )
}

fn request() -> ExportDawprojectRequest {
    ExportDawprojectRequest {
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
        title: Some("Fixture Song".into()),
        suggested_name: None,
        credits: None,
        tags: crate::commands::song_tags::SongTags {
            artist: Some("Ada & Veter".into()),
            album: Some("Winter Tapes".into()),
            date: Some("2026".into()),
            ..Default::default()
        },
    }
}

fn performed_request() -> ExportDawprojectRequest {
    let mut performed = request();
    let track = performed.plan.tracks[0].id.clone();
    let control = |frame: u64, controller: u8, value: u8| nodaw_dsp::plan::PlanEvent {
        frame,
        kind: nodaw_dsp::plan::PlanEventKind::Control {
            track: track.clone(),
            controller,
            value,
        },
    };

    performed.plan.events.extend([
        control(0, 64, 127),
        control(24_000, 64, 0),
        control(0, 11, 90),
        control(12_000, 11, 127),
        nodaw_dsp::plan::PlanEvent {
            frame: 6_000,
            kind: nodaw_dsp::plan::PlanEventKind::PitchBend {
                track: track.clone(),
                semitones: -2.0,
            },
        },
    ]);
    performed.plan.events.sort_by_key(|event| event.frame);
    performed
}

#[test]
fn carries_controller_and_bend_lanes_next_to_the_notes() {
    let dir = temp_dir("points");
    let path = dir.join("performed.dawproject");

    build_dawproject(&performed_request(), EngineFactories::default(), &path).expect("dawproject");

    let mut archive =
        zip::ZipArchive::new(std::fs::File::open(&path).expect("zip")).expect("archive");
    let project = read_entry(&mut archive, "project.xml");

    assert!(
        project
            .contains("<Target expression=\"channelController\" channel=\"0\" controller=\"64\"/>"),
        "{project}"
    );
    assert!(
        project.contains("interpolation=\"hold\""),
        "the pedal holds its value"
    );
    assert!(project.contains("controller=\"11\""), "expression lane");
    assert!(
        project.contains("<Target expression=\"pitchBend\""),
        "bend lane"
    );
    assert!(project.matches("<Points ").count() >= 3);
}

fn read_entry(archive: &mut zip::ZipArchive<std::fs::File>, name: &str) -> String {
    let mut file = archive.by_name(name).expect("entry");
    let mut text = String::new();

    file.read_to_string(&mut text).expect("read entry");

    text
}

#[test]
fn writes_a_dawproject_package_with_xml_and_stems() {
    let dir = temp_dir("package");
    let path = dir.join("fixture.dawproject");
    let request = request();
    let result = build_dawproject(&request, EngineFactories::default(), &path).expect("dawproject");

    assert!(path.exists());
    assert!(result.bytes > 0);
    assert_eq!(
        result.tracks,
        request.plan.tracks.len() + request.plan.buses.len() + 1
    );
    assert!(result.audio_files > request.plan.tracks.len() + request.plan.buses.len());

    let file = std::fs::File::open(&path).expect("zip");
    let mut archive = zip::ZipArchive::new(file).expect("archive");
    let project = read_entry(&mut archive, "project.xml");
    let metadata = read_entry(&mut archive, "metadata.xml");
    let names: Vec<String> = (0..archive.len())
        .map(|index| archive.by_index(index).expect("entry").name().to_string())
        .collect();

    assert!(
        metadata.contains("<Title>Fixture Song</Title>")
            && metadata.contains("<Artist>Ada &amp; Veter</Artist>")
            && metadata.contains("<Album>Winter Tapes</Album>")
            && metadata.contains("<Year>2026</Year>"),
        "{metadata}"
    );

    let document = roxmltree::Document::parse(&project).expect("project xml");
    let root = document.root_element();

    assert_eq!(root.tag_name().name(), "Project");
    assert_eq!(root.attribute("version"), Some("1.0"));

    let application = document
        .descendants()
        .find(|node| node.has_tag_name("Application"))
        .expect("application");

    assert_eq!(application.attribute("name"), Some("NoDAW"));

    let tempo = document
        .descendants()
        .find(|node| node.has_tag_name("Tempo"))
        .expect("tempo");
    let bpm = request.plan.tempo_map.bpm;

    assert!(
        (tempo
            .attribute("value")
            .expect("tempo value")
            .parse::<f64>()
            .expect("bpm")
            - bpm)
            .abs()
            < 1.0e-6
    );

    let meter = document
        .descendants()
        .find(|node| node.has_tag_name("TimeSignature"))
        .expect("meter");

    assert_eq!(meter.attribute("numerator"), Some("3"));
    assert_eq!(meter.attribute("denominator"), Some("4"));

    let tracks = document
        .descendants()
        .filter(|node| node.has_tag_name("Track"))
        .count();

    assert_eq!(
        tracks,
        request.plan.tracks.len() + request.plan.buses.len() + 1
    );

    let master_channel = document
        .descendants()
        .find(|node| node.has_tag_name("Channel") && node.attribute("role") == Some("master"))
        .expect("master channel");

    assert!(master_channel.attribute("destination").is_none());

    let notes = document
        .descendants()
        .filter(|node| node.has_tag_name("Note"))
        .count();
    let expected = crate::commands::handoff::handoff_notes(&request.plan).len();

    assert!(expected > 0);
    assert_eq!(notes, expected);

    let markers: Vec<&str> = document
        .descendants()
        .filter(|node| node.has_tag_name("Marker"))
        .filter_map(|node| node.attribute("name"))
        .collect();

    assert_eq!(markers, vec!["intro#1", "A#1"]);

    let track_types: Vec<&str> = document
        .descendants()
        .filter(|node| node.has_tag_name("Track"))
        .filter_map(|node| node.attribute("contentType"))
        .collect();

    assert_eq!(
        track_types.len(),
        request.plan.tracks.len() + request.plan.buses.len() + 1
    );
    assert!(track_types.iter().all(|kind| kind.contains("audio")));

    let master = document
        .descendants()
        .find(|node| {
            node.has_tag_name("Track") && node.attribute("name") == Some("Master (reference)")
        })
        .expect("master reference track");
    let master_lanes = document
        .descendants()
        .filter(|node| {
            node.has_tag_name("Lanes") && node.attribute("track") == master.attribute("id")
        })
        .collect::<Vec<_>>();

    assert!(
        master_lanes.iter().any(|lanes| lanes
            .descendants()
            .any(|node| node.has_tag_name("Clip") && node.attribute("enable") == Some("false"))),
        "the mastered reference must ship disabled"
    );

    let mut enabled_files: Vec<String> = Vec::new();
    let mut disabled_files: Vec<String> = Vec::new();

    for lanes in document
        .descendants()
        .filter(|node| node.has_tag_name("Lanes") && node.attribute("track").is_some())
    {
        let Some(clip) = lanes
            .children()
            .find(|node| node.has_tag_name("Clips"))
            .and_then(|clips| clips.children().find(|node| node.has_tag_name("Clip")))
        else {
            continue;
        };
        let Some(file) = clip
            .descendants()
            .find(|node| node.has_tag_name("File"))
            .and_then(|node| node.attribute("path"))
        else {
            continue;
        };

        if clip.attribute("enable") == Some("false") {
            disabled_files.push(file.to_string());
        } else {
            enabled_files.push(file.to_string());
        }
    }

    assert_eq!(
        enabled_files.len(),
        request.plan.buses.len(),
        "{enabled_files:?}"
    );
    assert!(disabled_files.len() > request.plan.tracks.len());

    assert!(names.iter().any(|name| name.starts_with("audio/track-01-")));
    assert!(names.iter().any(|name| name.starts_with("audio/bus-")));
    assert!(names.iter().any(|name| name == "audio/master.wav"));

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn unmuted_audio_sums_to_the_premaster_reference() {
    let dir = temp_dir("sum");
    let path = dir.join("fixture.dawproject");
    let mut request = request();
    request.plan.buses[0].gain_db = -6.0;

    build_dawproject(&request, EngineFactories::default(), &path).expect("dawproject");

    let file = std::fs::File::open(&path).expect("zip");
    let mut archive = zip::ZipArchive::new(file).expect("archive");
    let project = read_entry(&mut archive, "project.xml");
    let document = roxmltree::Document::parse(&project).expect("project xml");
    let mut sum: Option<Vec<f32>> = None;
    let channel = |id: &str| {
        document
            .descendants()
            .find(|node| node.has_tag_name("Channel") && node.attribute("id") == Some(id))
    };
    let volume_of = |channel: roxmltree::Node| {
        channel
            .children()
            .find(|node| node.has_tag_name("Volume"))
            .and_then(|node| node.attribute("value"))
            .and_then(|value| value.parse::<f32>().ok())
            .unwrap_or(1.0)
    };
    let gain_of = |track: &str| {
        let own = document
            .descendants()
            .find(|node| node.has_tag_name("Track") && node.attribute("id") == Some(track))
            .and_then(|node| node.children().find(|child| child.has_tag_name("Channel")))
            .expect("track channel");
        let fed = own
            .attribute("destination")
            .and_then(channel)
            .filter(|bus| bus.attribute("role") != Some("master"));

        volume_of(own) * fed.map_or(1.0, volume_of)
    };

    for lanes in document
        .descendants()
        .filter(|node| node.has_tag_name("Lanes") && node.attribute("track").is_some())
    {
        let Some(clip) = lanes
            .children()
            .find(|node| node.has_tag_name("Clips"))
            .and_then(|clips| clips.children().find(|node| node.has_tag_name("Clip")))
        else {
            continue;
        };

        if clip.attribute("enable") == Some("false") {
            continue;
        }

        let Some(file) = clip
            .descendants()
            .find(|node| node.has_tag_name("File"))
            .and_then(|node| node.attribute("path"))
        else {
            continue;
        };
        let bytes = {
            let mut entry = archive.by_name(file).expect("audio entry");
            let mut buffer = Vec::new();

            entry.read_to_end(&mut buffer).expect("read audio");

            buffer
        };
        let gain = gain_of(lanes.attribute("track").expect("lane track"));
        let samples: Vec<f32> = read_wav_i24(&bytes)
            .iter()
            .map(|sample| sample * gain)
            .collect();

        sum = Some(match sum {
            None => samples,
            Some(current) => current
                .iter()
                .zip(&samples)
                .map(|(left, right)| left + right)
                .collect(),
        });
    }

    let summed = sum.expect("enabled audio");
    let premaster = read_wav_i24(&{
        let mut entry = archive.by_name("audio/premaster.wav").expect("premaster");
        let mut buffer = Vec::new();

        entry.read_to_end(&mut buffer).expect("read premaster");

        buffer
    });

    assert_eq!(summed.len(), premaster.len());

    let rms = |samples: &[f32]| {
        (samples.iter().map(|sample| sample * sample).sum::<f32>() / samples.len() as f32).sqrt()
    };
    let summed_rms = rms(&summed);
    let premaster_rms = rms(&premaster);

    assert!(premaster_rms > 0.0);
    assert!(
        (summed_rms - premaster_rms).abs() / premaster_rms < 0.01,
        "enabled stems {summed_rms} vs premaster {premaster_rms}"
    );

    let residual: Vec<f32> = summed
        .iter()
        .zip(&premaster)
        .map(|(left, right)| left - right)
        .collect();
    let residual_rms = rms(&residual);

    assert!(
        residual_rms / premaster_rms < 0.01,
        "enabled stems differ from the premaster: residual {residual_rms} vs {premaster_rms}"
    );

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn tempo_changes_drive_automation_and_audio_warps() {
    let dir = temp_dir("tempo");
    let path = dir.join("fixture.dawproject");
    let mut request = request();

    request.plan.tempo_map = nodaw_dsp::plan::TempoMap {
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
    request.markers = vec![HandoffMarker {
        name: "A#1".into(),
        frame: 48_000,
        end_frame: 96_000,
    }];

    build_dawproject(&request, EngineFactories::default(), &path).expect("dawproject");

    let file = std::fs::File::open(&path).expect("zip");
    let mut archive = zip::ZipArchive::new(file).expect("archive");
    let project = read_entry(&mut archive, "project.xml");
    let document = roxmltree::Document::parse(&project).expect("project xml");

    let points: Vec<(f64, f64)> = document
        .descendants()
        .filter(|node| node.has_tag_name("TempoAutomation"))
        .flat_map(|node| node.children())
        .filter(|node| node.has_tag_name("RealPoint"))
        .map(|node| {
            (
                node.attribute("time").expect("time").parse().expect("time"),
                node.attribute("value")
                    .expect("value")
                    .parse()
                    .expect("value"),
            )
        })
        .collect();

    assert_eq!(points.len(), 2);
    assert!((points[0].0 - 0.0).abs() < 1.0e-9 && (points[0].1 - 120.0).abs() < 1.0e-9);
    assert!((points[1].0 - 2.0).abs() < 1.0e-9 && (points[1].1 - 60.0).abs() < 1.0e-9);

    let warps: Vec<(f64, f64)> = document
        .descendants()
        .filter(|node| node.has_tag_name("Warp"))
        .take(3)
        .map(|node| {
            (
                node.attribute("time").expect("time").parse().expect("time"),
                node.attribute("contentTime")
                    .expect("contentTime")
                    .parse()
                    .expect("contentTime"),
            )
        })
        .collect();

    assert_eq!(warps.len(), 3);
    assert!((warps[0].0 - 0.0).abs() < 1.0e-9 && (warps[0].1 - 0.0).abs() < 1.0e-9);
    assert!((warps[1].0 - 2.0).abs() < 1.0e-9 && (warps[1].1 - 1.0).abs() < 1.0e-9);

    let marker_beats = 2.0f64;
    let seconds = warps[1].1
        + (marker_beats - warps[1].0) * (warps[2].1 - warps[1].1) / (warps[2].0 - warps[1].0);

    assert!((seconds - crate::commands::handoff::frame_to_seconds(48_000)).abs() < 1.0e-6);

    let _ = std::fs::remove_dir_all(&dir);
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
fn validates_against_the_reference_schema_when_xmllint_is_available() {
    if std::process::Command::new("xmllint")
        .arg("--version")
        .output()
        .is_err()
    {
        return;
    }

    let dir = temp_dir("schema");
    let mut requests = vec![("plain", request())];
    let mut tempo = request();

    tempo.plan.tempo_map = nodaw_dsp::plan::TempoMap {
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
    requests.push(("tempo", tempo));
    requests.push(("performed", performed_request()));

    let project_xsd = dir.join("Project.xsd");
    let metadata_xsd = dir.join("MetaData.xsd");

    std::fs::write(
        &project_xsd,
        include_str!("../../../../tests/Application/Export/Dawproject/Project.xsd"),
    )
    .expect("schema");
    std::fs::write(
        &metadata_xsd,
        include_str!("../../../../tests/Application/Export/Dawproject/MetaData.xsd"),
    )
    .expect("schema");

    for (tag, request) in requests {
        let path = dir.join(format!("{tag}.dawproject"));

        build_dawproject(&request, EngineFactories::default(), &path).expect("dawproject");

        let file = std::fs::File::open(&path).expect("zip");
        let mut archive = zip::ZipArchive::new(file).expect("archive");
        let project_path = dir.join(format!("{tag}-project.xml"));
        let metadata_path = dir.join(format!("{tag}-metadata.xml"));

        std::fs::write(&project_path, read_entry(&mut archive, "project.xml")).expect("project");
        std::fs::write(&metadata_path, read_entry(&mut archive, "metadata.xml")).expect("metadata");

        for (xml, xsd) in [
            (&project_path, &project_xsd),
            (&metadata_path, &metadata_xsd),
        ] {
            let output = std::process::Command::new("xmllint")
                .arg("--noout")
                .arg("--schema")
                .arg(xsd)
                .arg(xml)
                .output()
                .expect("xmllint");

            assert!(
                output.status.success(),
                "{tag} {}: {}",
                xml.display(),
                String::from_utf8_lossy(&output.stderr)
            );
        }
    }

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn rejects_a_plan_without_duration() {
    let mut request = request();

    request.plan.duration_frames = 0;

    let dir = temp_dir("empty");
    let error = build_dawproject(
        &request,
        EngineFactories::default(),
        &dir.join("empty.dawproject"),
    )
    .expect_err("no duration");

    assert!(error.contains("no duration"), "{error}");

    let _ = std::fs::remove_dir_all(&dir);
}

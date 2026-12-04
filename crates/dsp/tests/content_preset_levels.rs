use std::path::{Path, PathBuf};
use std::sync::Arc;

use nodaw_dsp::analysis::loudness;
use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::factories::DefaultInstrumentFactory;
use nodaw_dsp::plan::*;
use nodaw_dsp::sampler::sfizz::sfizz_plan;
use nodaw_dsp::traits::EngineFactories;

fn content_root() -> PathBuf {
    if let Ok(dir) = std::env::var("NODAW_CONTENT_DIR") {
        return PathBuf::from(dir);
    }

    let home = std::env::var("HOME").unwrap_or_else(|_| ".".into());

    PathBuf::from(home).join(".cache/nodaw/content")
}

fn manifest_gain(root: &Path, pack: &str, instrument: &str) -> Option<f32> {
    let text = std::fs::read_to_string(root.join(pack).join("pack.json")).ok()?;
    let value: serde_json::Value = serde_json::from_str(&text).ok()?;
    let entry = value["instruments"]
        .as_array()?
        .iter()
        .find(|entry| entry["id"] == instrument)?;

    entry["gainDb"].as_f64().map(|gain| gain as f32)
}

fn window(role: &str) -> (f32, f32) {
    match role {
        "bass" => (-11.0, -3.0),
        "pad" | "keys" => (-13.0, -6.0),
        "lead" => (-11.0, -3.5),
        "drums" => (-9.0, -1.5),
        _ => (-13.0, -3.0),
    }
}

fn calibrated_plan(instrument: InstrumentPlan, gain_db: f32, events: Vec<PlanEvent>) -> RenderPlan {
    let instrument_gain = gain_db.min(24.0);
    let track_gain = (gain_db - instrument_gain).max(0.0);
    let mut with_gain = instrument;

    with_gain.gain_db += instrument_gain;

    RenderPlan {
        version: PLAN_VERSION,
        engine: "content-levels".into(),
        gen: 1,
        sample_rate: INTERNAL_SAMPLE_RATE,
        duration_frames: INTERNAL_SAMPLE_RATE as u64 * 4,
        tempo_map: TempoMap {
            bpm: 120.0,
            changes: Vec::new(),
            meters: None,
        },
        tracks: vec![TrackPlan {
            id: "sampler".into(),
            instrument: with_gain,
            gain_db: -8.0 + track_gain,
            pan: 0.0,
            mute: false,
            solo: false,
            bus: "master".into(),
            sends: Vec::new(),
            inserts: Vec::new(),
        }],
        buses: Vec::new(),
        master: MasterPlan {
            gain_db: -1.0,
            inserts: Vec::new(),
        },
        events,
        automation: Vec::new(),
        dependencies: Vec::new(),
        hash: "content-levels".into(),
    }
}

fn note(frame: u64, id: u64, pitch: u8, velocity: u8) -> PlanEvent {
    PlanEvent {
        frame,
        kind: PlanEventKind::NoteOn {
            track: "sampler".into(),
            id,
            pitch,
            velocity,
            articulation: None,
            glide: false,
        },
    }
}

fn note_off(frame: u64, id: u64, pitch: u8) -> PlanEvent {
    PlanEvent {
        frame,
        kind: PlanEventKind::NoteOff {
            track: "sampler".into(),
            id,
            pitch,
        },
    }
}

fn single_note() -> Vec<PlanEvent> {
    vec![note(0, 1, 60, 100), note_off(48_000, 1, 60)]
}

fn phrase() -> Vec<PlanEvent> {
    let mut events = Vec::new();

    for (index, pitch) in [60u8, 64, 67, 72].iter().enumerate() {
        let frame = index as u64 * 24_000;
        let id = index as u64 + 1;

        events.push(note(frame, id, *pitch, 100));
        events.push(note_off(frame + 22_000, id, *pitch));
    }

    events
}

fn measure(root: &Path, plan: &RenderPlan, frames: usize) -> (f32, f32) {
    let factories = EngineFactories {
        instruments: Arc::new(DefaultInstrumentFactory::exporting(Some(
            root.to_path_buf(),
        ))),
        effects: EngineFactories::default().effects,
    };
    let mut engine = Engine::with_factories(plan, OutputMode::Export, factories).expect("plan");
    let mut output = vec![0.0f32; frames * 2];

    engine.process(&mut output);

    let peak = output
        .iter()
        .fold(0.0f32, |peak, sample| peak.max(sample.abs()));
    let lufs = loudness::measure(&output, INTERNAL_SAMPLE_RATE as f32)
        .integrated_lufs
        .unwrap_or(f32::NAN);

    (20.0 * peak.max(1.0e-9).log10(), lufs)
}

fn reference_preset() -> (InstrumentPlan, f32) {
    let text = include_str!("../../../tests/Application/Audio/Config/preset-plans.fixture.json");
    let fixture: serde_json::Value = serde_json::from_str(text).expect("preset fixture");
    let entry = fixture["presets"]
        .as_array()
        .expect("presets")
        .iter()
        .find(|entry| entry["id"] == "synth/e-piano")
        .expect("synth/e-piano");
    let track = &entry["plan"]["tracks"][0];
    let instrument: InstrumentPlan =
        serde_json::from_value(track["instrument"].clone()).expect("instrument");
    let gain = track["gainDb"].as_f64().expect("track gain") as f32;

    (instrument, gain)
}

#[cfg(feature = "sfizz")]
#[test]
fn content_presets_are_calibrated_into_their_peak_windows() {
    let root = content_root();

    if !root.join("salamander").is_dir() || !root.join("vcsl-mallets").is_dir() {
        eprintln!("[nodaw] sampler content missing; skipping content preset calibration");

        return;
    }

    let (reference_instrument, reference_gain) = reference_preset();
    let (_, reference_lufs) = measure(
        &root,
        &calibrated_plan(reference_instrument, reference_gain, phrase()),
        INTERNAL_SAMPLE_RATE as usize * 4,
    );

    eprintln!("[content-levels] synth/e-piano reference -> {reference_lufs:.1} LUFS");

    for (pack, instrument, file, role) in [
        ("salamander", "salamander/grand", "grand.sfz", "keys"),
        (
            "vcsl-mallets",
            "vcsl-mallets/balafon",
            "balafon.sfz",
            "keys",
        ),
    ] {
        let gain = manifest_gain(&root, pack, instrument)
            .unwrap_or_else(|| panic!("`{instrument}` has no gainDb in its manifest"));
        let (raw_single, _) = measure(
            &root,
            &calibrated_plan(
                sfizz_plan(format!("{pack}/{file}"), 0.0),
                0.0,
                single_note(),
            ),
            48_000,
        );
        let (raw_phrase, _) = measure(
            &root,
            &calibrated_plan(sfizz_plan(format!("{pack}/{file}"), 0.0), 0.0, phrase()),
            INTERNAL_SAMPLE_RATE as usize * 4,
        );
        let (single, _) = measure(
            &root,
            &calibrated_plan(
                sfizz_plan(format!("{pack}/{file}"), 0.0),
                gain,
                single_note(),
            ),
            48_000,
        );
        let (phrase_peak, lufs) = measure(
            &root,
            &calibrated_plan(sfizz_plan(format!("{pack}/{file}"), 0.0), gain, phrase()),
            INTERNAL_SAMPLE_RATE as usize * 4,
        );
        let (low, high) = window(role);

        eprintln!(
            "[content-levels] {instrument} gain {gain:.1} dB: single {single:.1} dBFS (window {low}..{high}), phrase peak {phrase_peak:.1} dBFS, {lufs:.1} LUFS (reference {reference_lufs:.1})"
        );

        assert!(
            single >= low - 0.3 && single <= high + 0.3,
            "{instrument}: single-note peak {single:.1} dBFS outside {low}..{high}"
        );
        assert!(
            raw_phrase + gain <= 0.0,
            "{instrument}: calibrated phrase would peak at {:.1} dBFS",
            raw_phrase + gain
        );
        assert!(
            phrase_peak <= -0.3,
            "{instrument}: phrase peak {phrase_peak:.1} dBFS is above the safety ceiling"
        );
        assert!(
            raw_single + gain > raw_single,
            "{instrument}: calibration must boost the pack"
        );
    }
}

fn gm_note_peak(root: &Path, instrument: &InstrumentPlan, gain: f32, pitch: u8) -> f32 {
    let events = vec![note(0, 1, pitch, 100)];

    measure(
        root,
        &calibrated_plan(instrument.clone(), gain, events),
        INTERNAL_SAMPLE_RATE as usize * 4,
    )
    .0
}

#[test]
fn gm_presets_are_calibrated_into_their_peak_windows() {
    let root = content_root();
    let Ok(text) = std::fs::read_to_string(root.join("gm-musescore/pack.json")) else {
        eprintln!("[nodaw] gm-musescore missing; skipping GM calibration");

        return;
    };
    let manifest: serde_json::Value = serde_json::from_str(&text).expect("gm manifest");
    let instruments = manifest["instruments"].as_array().expect("instruments");

    assert_eq!(instruments.len(), 136, "128 programs and 8 kits");

    let failures: Vec<String> = nodaw_dsp::testing::parallel_map(instruments, |entry| {
        let id = entry["id"].as_str().expect("id");
        let bank = entry["bank"].as_u64().expect("bank") as u16;
        let program = entry["program"].as_u64().expect("program") as u8;
        let gain = entry["gainDb"].as_f64().expect("gainDb") as f32;
        let role = entry["roles"][0].as_str().expect("role");
        let path = format!("gm-musescore/{}", entry["path"].as_str().expect("path"));
        let instrument = nodaw_dsp::soundfont::soundfont_plan(path, bank, program, 0.0);
        let pitches: &[u8] = if bank == nodaw_dsp::soundfont::DRUM_BANK {
            &[36, 38, 42]
        } else {
            &[36, 48, 60, 72, 84, 96]
        };
        let hottest = pitches
            .iter()
            .map(|pitch| gm_note_peak(&root, &instrument, gain, *pitch))
            .fold(f32::NEG_INFINITY, f32::max);
        let (phrase_peak, _) = measure(
            &root,
            &calibrated_plan(instrument.clone(), gain, phrase()),
            INTERNAL_SAMPLE_RATE as usize * 4,
        );
        let (low, high) = window(role);
        let mut problems = Vec::new();

        if hottest < low - 0.3 || hottest > high + 0.3 {
            problems.push(format!(
                "{id}: hottest note {hottest:.1} dBFS outside the {role} window {low}..{high}"
            ));
        }

        if phrase_peak > -0.3 {
            problems.push(format!(
                "{id}: phrase peak {phrase_peak:.1} dBFS is above the safety ceiling"
            ));
        }

        problems
    })
    .into_iter()
    .flatten()
    .collect();

    assert!(failures.is_empty(), "{}", failures.join("\n"));
}

fn lane_hit(entry: &serde_json::Value, frame: u64, id: u64, velocity: u8) -> Vec<PlanEvent> {
    let pitch = entry["notes"][0].as_u64().expect("lane note") as u8;
    let mut events: Vec<PlanEvent> = entry["cc"]
        .as_object()
        .into_iter()
        .flatten()
        .map(|(controller, value)| PlanEvent {
            frame,
            kind: PlanEventKind::Control {
                track: "sampler".into(),
                controller: controller.parse().expect("controller"),
                value: value.as_u64().expect("cc value") as u8,
            },
        })
        .collect();

    events.push(note(frame, id, pitch, velocity));
    events.push(note_off(frame + 12_000, id, pitch));

    events
}

#[cfg(feature = "sfizz")]
#[test]
fn recorded_kits_balance_kick_snare_and_hat_in_the_drums_window() {
    let root = content_root();
    let Ok(folders) = std::fs::read_dir(&root) else {
        eprintln!("[nodaw] content missing; skipping kit balance");

        return;
    };
    let (low, high) = window("drums");
    let mut problems = Vec::new();

    for folder in folders.flatten() {
        let Ok(text) = std::fs::read_to_string(folder.path().join("pack.json")) else {
            continue;
        };
        let manifest: serde_json::Value = serde_json::from_str(&text).expect("manifest");
        let pack = manifest["id"].as_str().expect("pack id");

        for entry in manifest["instruments"].as_array().into_iter().flatten() {
            let path = entry["path"].as_str().expect("path");
            let is_kit = entry["tags"]
                .as_array()
                .is_some_and(|tags| tags.iter().any(|tag| tag == "kit"));

            if !path.ends_with(".sfz") || !is_kit || !entry["drumMap"].is_object() {
                continue;
            }

            let id = entry["id"].as_str().expect("id");
            let gain = entry["gainDb"].as_f64().expect("gainDb") as f32;
            let map = &entry["drumMap"];
            let instrument = || sfizz_plan(format!("{pack}/{path}"), 0.0);
            let lane_peak = |lane: &str| {
                measure(
                    &root,
                    &calibrated_plan(instrument(), gain, lane_hit(&map[lane], 0, 1, 100)),
                    48_000,
                )
                .0
            };
            let (kick, snare, hat) = (lane_peak("k"), lane_peak("s"), lane_peak("h"));
            let backbeat = kick.max(snare);

            eprintln!(
                "[kit-balance] {id} gain {gain:.1}: k {kick:.1} s {snare:.1} h {hat:.1} dBFS"
            );

            for (lane, peak) in [("k", kick), ("s", snare)] {
                if peak < low - 0.3 || peak > high + 0.3 {
                    problems.push(format!("{id}: lane `{lane}` peaks at {peak:.1} dBFS, outside the drums window {low}..{high}"));
                }
            }

            if hat > backbeat || hat < backbeat - 15.0 {
                problems.push(format!("{id}: closed hat {hat:.1} dBFS is not 0-15 dB under the backbeat ({backbeat:.1})"));
            }

            let groove: Vec<PlanEvent> = [
                ("k", 116),
                ("h", 90),
                ("s", 116),
                ("h", 90),
                ("k", 116),
                ("k", 100),
                ("s", 116),
                ("h", 90),
            ]
            .iter()
            .enumerate()
            .flat_map(|(step, (lane, velocity))| {
                lane_hit(
                    &map[*lane],
                    step as u64 * 12_000,
                    step as u64 + 1,
                    *velocity,
                )
            })
            .collect();
            let (groove_peak, _) = measure(
                &root,
                &calibrated_plan(instrument(), gain, groove),
                INTERNAL_SAMPLE_RATE as usize * 3,
            );

            eprintln!("[kit-balance] {id} accented groove: {groove_peak:.1} dBFS");

            if groove_peak > -1.0 {
                problems.push(format!("{id}: accented groove peaks at {groove_peak:.1} dBFS, less than 1 dB under full scale"));
            }
        }
    }

    assert!(problems.is_empty(), "{}", problems.join("\n"));
}

#[cfg(feature = "sfizz")]
#[test]
fn recorded_kits_sound_on_every_mapped_lane() {
    let root = content_root();
    let Ok(folders) = std::fs::read_dir(&root) else {
        eprintln!("[nodaw] content missing; skipping kit lanes");

        return;
    };
    let mut silent = Vec::new();

    for folder in folders.flatten() {
        let Ok(text) = std::fs::read_to_string(folder.path().join("pack.json")) else {
            continue;
        };
        let manifest: serde_json::Value = serde_json::from_str(&text).expect("manifest");
        let pack = manifest["id"].as_str().expect("pack id");

        for entry in manifest["instruments"].as_array().into_iter().flatten() {
            let path = entry["path"].as_str().expect("path");
            let Some(map) = entry["drumMap"]
                .as_object()
                .filter(|_| path.ends_with(".sfz"))
            else {
                continue;
            };
            let gain = entry["gainDb"].as_f64().expect("gainDb") as f32;

            for (lane, lane_entry) in map {
                let plan = calibrated_plan(
                    sfizz_plan(format!("{pack}/{path}"), 0.0),
                    gain,
                    lane_hit(lane_entry, 0, 1, 100),
                );

                if measure(&root, &plan, 48_000).0 < -60.0 {
                    silent.push(format!("{} `{lane}`", entry["id"]));
                }
            }
        }
    }

    assert!(
        silent.is_empty(),
        "silent drum-map lanes: {}",
        silent.join(", ")
    );
}

use std::sync::atomic::AtomicBool;

use nodaw_dsp::export::{capture_stems, render_mastered_stems_to_dir, render_stems_to_dir};
use nodaw_dsp::offline::{OfflineRenderOptions, SampleFormat};
use nodaw_dsp::testing::fixture_plan;
use nodaw_dsp::traits::EngineFactories;

const RATE: f32 = 48_000.0;

fn options() -> OfflineRenderOptions {
    OfflineRenderOptions {
        block_frames: 4_096,
        max_tail_seconds: 2.0,
    }
}

fn cancel() -> AtomicBool {
    AtomicBool::new(false)
}

#[test]
fn bus_stems_resum_to_the_premaster_reference() {
    let plan = fixture_plan();
    let capture = capture_stems(&plan, options(), EngineFactories::default(), &cancel())
        .expect("stems capture");

    assert_eq!(capture.tracks.len(), plan.tracks.len());
    assert_eq!(capture.buses.len(), plan.buses.len());
    assert!(capture.frames > 0);
    assert_eq!(capture.master_input.len() as u64 / 2, capture.frames);

    for (index, stem) in capture.tracks.iter().enumerate() {
        assert_eq!(
            stem.len() as u64 / 2,
            capture.frames,
            "track {index} length"
        );
    }

    for (index, stem) in capture.buses.iter().enumerate() {
        assert_eq!(stem.len() as u64 / 2, capture.frames, "bus {index} length");
    }

    let master_frames = capture.master.len() as u64 / 2;
    let drift = master_frames.abs_diff(capture.frames);

    assert!(
        drift <= (RATE * 0.05) as u64,
        "master length {master_frames} drifts {drift} frames from the stems"
    );

    let mut worst = 0.0f32;

    for frame in 0..capture.frames as usize {
        for channel in 0..2 {
            let sum: f32 = capture
                .buses
                .iter()
                .map(|stem| stem[frame * 2 + channel])
                .sum();

            worst = worst.max((sum - capture.master_input[frame * 2 + channel]).abs());
        }
    }

    assert!(worst <= 1.0e-6, "bus stems re-sum with a {worst} error");
}

#[test]
fn pre_master_content_starts_at_bar_one() {
    let plan = fixture_plan();
    let capture = capture_stems(&plan, options(), EngineFactories::default(), &cancel())
        .expect("stems capture");
    let first_loud = capture
        .master_input
        .iter()
        .position(|sample| sample.abs() >= 1.0e-4)
        .map(|index| index / 2)
        .expect("the fixture starts with notes");

    assert!(
        first_loud <= (RATE * 0.05) as usize,
        "pre-master content starts {first_loud} frames late"
    );
}

#[test]
fn sidechain_feeds_stay_real_in_the_single_pass() {
    let mut plan = fixture_plan();
    let bass = plan
        .tracks
        .iter()
        .position(|track| track.id == "bass")
        .expect("bass track");
    let noise = plan
        .tracks
        .iter()
        .position(|track| track.id == "noise")
        .expect("noise track");

    plan.tracks[noise].gain_db = 24.0;

    let duck = plan.tracks[bass]
        .inserts
        .iter_mut()
        .find(|insert| insert.kind == "compressor")
        .expect("bass duck compressor");

    duck.params["thresholdDb"] = serde_json::json!(-60.0);

    let full = capture_stems(&plan, options(), EngineFactories::default(), &cancel())
        .expect("full capture");
    let mut muted = plan.clone();

    muted.tracks[noise].mute = true;

    let without = capture_stems(&muted, options(), EngineFactories::default(), &cancel())
        .expect("muted capture");
    let difference = full.tracks[bass]
        .iter()
        .zip(without.tracks[bass].iter())
        .map(|(left, right)| (left - right).abs())
        .fold(0.0f32, f32::max);

    assert!(
        difference > 1.0e-4,
        "the sidechain feed did not reach the captured stem: {difference}"
    );
}

#[test]
fn stem_files_are_written_aligned_and_named() {
    let plan = fixture_plan();
    let dir = std::env::temp_dir().join(format!("nodaw-stems-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).expect("stem dir");

    let summary = render_stems_to_dir(
        &plan,
        options(),
        EngineFactories::default(),
        SampleFormat::F32,
        &dir,
        Some("Salamander Grand Piano — CC-BY-3.0, Alexander Holm"),
        &cancel(),
    )
    .expect("stem export");

    assert_eq!(
        summary.files.len(),
        plan.tracks.len() + plan.buses.len() + 2
    );
    assert!(summary.frames > 0);

    for file in &summary.files {
        assert!(file.path.exists(), "{} missing", file.path.display());
        assert_eq!(file.frames, summary.frames, "{} length", file.id);
        assert!(file.peak > 0.0, "{} is silent", file.id);

        let name = file
            .path
            .file_name()
            .expect("file name")
            .to_string_lossy()
            .into_owned();

        assert!(
            name.chars()
                .all(|character| character.is_ascii_alphanumeric()
                    || character == '-'
                    || character == '.'),
            "unsafe stem name `{name}`"
        );

        let bytes = std::fs::read(&file.path).expect("stem bytes");
        let declared = u32::from_le_bytes([bytes[4], bytes[5], bytes[6], bytes[7]]) as usize;

        assert_eq!(declared, bytes.len() - 8, "{} RIFF size", name);
        assert!(
            bytes.windows(4).any(|window| window == b"ICMT"),
            "{name} has no ICMT chunk"
        );
        assert!(
            bytes.windows(12).any(|window| window == b"Salamander G"),
            "{name} carries no credits text"
        );
    }

    let names: Vec<String> = summary
        .files
        .iter()
        .map(|file| {
            file.path
                .file_name()
                .expect("file name")
                .to_string_lossy()
                .into_owned()
        })
        .collect();

    assert!(names.contains(&"premaster.wav".to_string()));
    assert!(names.contains(&"master.wav".to_string()));
    assert!(names.iter().any(|name| name.starts_with("track-01-")));
    assert!(names.iter().any(|name| name.starts_with("bus-")));

    let leftovers: Vec<String> = std::fs::read_dir(&dir)
        .expect("stem dir")
        .filter_map(|entry| entry.ok())
        .map(|entry| entry.file_name().to_string_lossy().into_owned())
        .filter(|name| name.ends_with(".part"))
        .collect();

    assert!(leftovers.is_empty(), "leftover part files: {leftovers:?}");

    let stems: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(dir.join("stems.json")).expect("stems.json"))
            .expect("stems json");

    assert_eq!(stems["format"]["id"], "nodaw/stems");
    assert_eq!(stems["sampleRate"], 48_000);
    assert_eq!(
        stems["files"].as_array().expect("files").len(),
        summary.files.len()
    );

    let again = render_stems_to_dir(
        &plan,
        options(),
        EngineFactories::default(),
        SampleFormat::F32,
        &dir,
        None,
        &cancel(),
    )
    .expect("second export");

    assert!(
        again
            .warnings
            .iter()
            .any(|warning| warning.contains("overwritten")),
        "{:?}",
        again.warnings
    );

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn mastered_stems_are_each_bus_through_the_master_chain() {
    let plan = fixture_plan();
    let dir = std::env::temp_dir().join(format!("nodaw-mastered-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).expect("stem dir");

    let premaster = capture_stems(&plan, options(), EngineFactories::default(), &cancel())
        .expect("pre-master capture");
    let summary = render_mastered_stems_to_dir(
        &plan,
        options(),
        EngineFactories::default(),
        SampleFormat::F32,
        &dir,
        None,
        &cancel(),
    )
    .expect("mastered stems");

    assert_eq!(summary.files.len(), plan.buses.len());
    assert!(summary.frames > 0);

    for (index, file) in summary.files.iter().enumerate() {
        assert_eq!(file.kind, "mastered");
        assert!(file.path.exists());
        assert!(file.peak > 0.0, "{} is silent", file.id);

        let name = file.path.file_name().expect("name").to_string_lossy();

        assert!(name.starts_with("mastered-"), "{name}");

        let mastered = read_f32(&file.path);
        let plain = &premaster.buses[index];
        let difference = mastered
            .iter()
            .zip(plain.iter())
            .map(|(left, right)| (left - right).abs())
            .fold(0.0f32, f32::max);

        assert!(
            difference > 1.0e-4,
            "mastered stem {} equals the pre-master bus stem",
            file.id
        );
    }

    let _ = std::fs::remove_dir_all(&dir);
}

fn read_f32(path: &std::path::Path) -> Vec<f32> {
    let bytes = std::fs::read(path).expect("wav bytes");
    let data = bytes
        .windows(4)
        .position(|window| window == b"data")
        .expect("data chunk")
        + 8;

    bytes[data..]
        .chunks_exact(4)
        .map(|value| f32::from_le_bytes([value[0], value[1], value[2], value[3]]))
        .collect()
}

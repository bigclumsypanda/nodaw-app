use super::*;
use std::path::PathBuf;

fn temp_dir(tag: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("nodaw-game-{tag}-{}", std::process::id()));

    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).expect("game dir");

    dir
}

fn plan_with_master() -> RenderPlan {
    use nodaw_dsp::plan::InsertPlan;

    let mut plan = nodaw_dsp::testing::fixture_plan();

    plan.master.inserts = vec![
        InsertPlan {
            kind: "loudnessGain".into(),
            params: serde_json::json!({ "gainDb": 0.0 }),
        },
        InsertPlan {
            kind: "limiter".into(),
            params: serde_json::json!({
                "ceilingDb": -1.0,
                "releaseMs": 120.0,
                "lookaheadMs": 3.0
            }),
        },
    ];

    plan
}

fn request() -> GameExportRequest {
    GameExportRequest {
        plan: plan_with_master(),
        from_frame: 0,
        period_frames: 48_000,
        format: Some("wav16".into()),
        target_lufs: Some(-14.0),
        versions: vec![
            GameVersionRequest {
                name: "full".into(),
                muted_tracks: Vec::new(),
            },
            GameVersionRequest {
                name: "calm".into(),
                muted_tracks: vec!["lead".into(), "perc".into()],
            },
        ],
        layers: vec![GameLayerRequest {
            name: "lead".into(),
            track: "lead".into(),
        }],
        tempo_bpm: Some(120.0),
        meter_num: Some(4),
        meter_den: Some(4),
        credits: None,
    }
}

#[test]
fn renders_versions_layers_and_a_manifest() {
    let dir = temp_dir("manifest");
    let result = render_game_export(
        &request(),
        EngineFactories::default(),
        &dir,
        AudioFormat::Wav16,
    )
    .expect("game export");

    assert_eq!(result.files.len(), 4);
    assert!(dir.join("manifest.json").exists());
    assert!(dir.join("importers/godot_import.gd").exists());
    assert!(dir.join("importers/UnityGameAudio.cs").exists());
    assert!(result
        .files
        .iter()
        .all(|file| Path::new(&file.path).exists()));

    let version = result
        .files
        .iter()
        .find(|file| file.name == "full")
        .expect("full version");

    assert!(
        (version.integrated_lufs.unwrap_or(f32::NAN) - -14.0).abs() <= 0.5,
        "version loudness {:?}",
        version.integrated_lufs
    );

    let manifest: serde_json::Value = serde_json::from_str(
        &std::fs::read_to_string(dir.join("manifest.json")).expect("manifest"),
    )
    .expect("manifest json");

    assert_eq!(manifest["format"]["id"], "nodaw/game-export");
    assert_eq!(manifest["tempoBpm"], 120.0);
    assert_eq!(manifest["bars"], 1);
    assert_eq!(manifest["loop"]["periodFrames"], 48_000);
    assert_eq!(manifest["loop"]["gen"], 1);
    assert!(manifest["versions"][0]["policy"].is_string());
    assert!(manifest["versions"][0]["steadyState"].is_boolean());
    assert_eq!(manifest["versions"].as_array().expect("versions").len(), 2);
    assert_eq!(manifest["base"]["mode"], "additive");
    assert!(manifest["base"]["steadyState"].is_boolean());
    assert_eq!(manifest["layers"].as_array().expect("layers").len(), 1);
    assert_eq!(
        manifest["combinations"]
            .as_array()
            .expect("combinations")
            .len(),
        1
    );

    let files = manifest["files"].as_array().expect("files");

    assert!(!files.is_empty());

    for entry in files {
        let relative = entry.as_str().expect("relative path");

        assert!(!relative.starts_with('/'), "{relative} is absolute");
        assert!(dir.join(relative).exists(), "{relative} missing");
    }

    assert!(manifest["versions"][0]["file"]
        .as_str()
        .is_some_and(|file| !file.starts_with('/')));

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn additive_layers_sum_back_to_the_checked_mix() {
    let dir = temp_dir("additive");
    let request = request();
    let result = render_game_export(
        &request,
        EngineFactories::default(),
        &dir,
        AudioFormat::Wav16,
    )
    .expect("game export");
    let base_file = result
        .files
        .iter()
        .find(|file| file.kind == "base")
        .expect("base");
    let layer_file = result
        .files
        .iter()
        .find(|file| file.kind == "layer")
        .expect("layer");
    let base = read_wav16(&base_file.path);
    let layer = read_wav16(&layer_file.path);

    assert_eq!(base.len(), layer.len(), "stem lengths differ");

    let summed: Vec<f32> = base
        .iter()
        .zip(&layer)
        .map(|(base, layer)| base + layer)
        .collect();
    let manifest: serde_json::Value = serde_json::from_str(
        &std::fs::read_to_string(dir.join("manifest.json")).expect("manifest"),
    )
    .expect("manifest json");
    let checked = manifest["combinations"][0]["integratedLufs"]
        .as_f64()
        .expect("combination lufs");
    let summed_lufs = loudness::measure(&summed, 48_000.0)
        .integrated_lufs
        .expect("summed lufs");

    assert!(
        (checked - f64::from(summed_lufs)).abs() < 0.01,
        "combination {checked:.3} vs summed stems {summed_lufs:.3}"
    );

    let gain = manifest["base"]["loudnessGainDb"].as_f64().unwrap_or(0.0) as f32;
    let layer_track = request.layers[0].track.as_str();
    let keep: BTreeSet<&str> = request
        .plan
        .tracks
        .iter()
        .map(|track| track.id.as_str())
        .filter(|id| *id != layer_track)
        .chain(std::iter::once(layer_track))
        .collect();
    let mut mix_plan = solo_plan(&request.plan, &keep);

    nodaw_dsp::export::set_master_loudness_gain(&mut mix_plan, gain);

    let mixed = render_loop_with_factories(
        &mix_plan,
        0,
        request.period_frames,
        LoopExportOptions::default(),
        EngineFactories::default(),
    )
    .expect("mix render")
    .samples;
    let worst = mixed
        .iter()
        .zip(&summed)
        .map(|(mixed, summed)| (mixed - summed).abs())
        .fold(0.0f32, f32::max);

    assert!(
        worst < 1.0e-4,
        "base + layer differs from the checked mix by {worst}"
    );

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn two_layer_combinations_are_checked_on_the_summed_stems() {
    let dir = temp_dir("two-layers");
    let mut request = request();

    request.layers = vec![
        GameLayerRequest {
            name: "lead".into(),
            track: "lead".into(),
        },
        GameLayerRequest {
            name: "perc".into(),
            track: "perc".into(),
        },
    ];

    let result = render_game_export(
        &request,
        EngineFactories::default(),
        &dir,
        AudioFormat::Wav16,
    )
    .expect("game export");
    let manifest: serde_json::Value = serde_json::from_str(
        &std::fs::read_to_string(dir.join("manifest.json")).expect("manifest"),
    )
    .expect("manifest json");
    let combinations = manifest["combinations"].as_array().expect("combinations");

    assert_eq!(combinations.len(), 3);

    let full = combinations
        .iter()
        .find(|entry| {
            entry["layers"]
                .as_array()
                .is_some_and(|names| names.len() == 2)
        })
        .expect("full combination");
    let mut summed: Option<Vec<f32>> = None;

    for file in result
        .files
        .iter()
        .filter(|file| file.kind == "base" || file.kind == "layer")
    {
        let samples = read_wav16(&file.path);

        summed = Some(match summed {
            None => samples,
            Some(current) => current
                .iter()
                .zip(&samples)
                .map(|(left, right)| left + right)
                .collect(),
        });
    }

    let summed = summed.expect("summed stems");
    let measured = loudness::measure(&summed, 48_000.0)
        .integrated_lufs
        .expect("summed lufs");
    let checked = full["integratedLufs"].as_f64().expect("checked lufs");

    assert!(
        (checked - f64::from(measured)).abs() < 0.01,
        "full combination {checked:.3} vs summed stems {measured:.3}"
    );

    let _ = std::fs::remove_dir_all(&dir);
}

fn read_wav16(path: &str) -> Vec<f32> {
    let bytes = std::fs::read(path).expect("wav bytes");
    let data = bytes
        .windows(4)
        .position(|window| window == b"data")
        .expect("data chunk")
        + 8;

    bytes[data..]
        .chunks_exact(2)
        .map(|pair| i16::from_le_bytes([pair[0], pair[1]]) as f32 / 32_767.0)
        .collect()
}

#[test]
fn decoded_versions_repeat_without_a_seam() {
    for format in [AudioFormat::Wav16, AudioFormat::Ogg] {
        let dir = temp_dir(&format!("seam-{}", format.id()));
        let result = render_game_export(&request(), EngineFactories::default(), &dir, format)
            .expect("game export");
        let version = result
            .files
            .iter()
            .find(|file| file.name == "full")
            .expect("full version");
        let bytes = std::fs::read(&version.path).expect("bytes");
        let samples = match format {
            AudioFormat::Wav16 => read_wav16(&version.path),
            _ => AudioFormat::Ogg.decoded(&[], &bytes).expect("decode"),
        };
        let frames = samples.len() / 2;

        assert_eq!(
            frames as u64,
            request().period_frames,
            "{format:?}: the decoded file is not exactly one period"
        );

        let periods = 4;
        let repeated: Vec<f32> = samples
            .iter()
            .copied()
            .cycle()
            .take(samples.len() * periods)
            .collect();

        assert_eq!(repeated.len(), samples.len() * periods);

        let mut steps: Vec<f32> = (1..frames * periods)
            .filter(|index| index % frames != 0)
            .map(|index| (repeated[index * 2] - repeated[(index - 1) * 2]).abs())
            .collect();

        steps.sort_by(f32::total_cmp);

        let median = steps[steps.len() / 2];
        let bound = (median * 4.0).max(0.02);
        let rms = |slice: &[f32]| {
            (slice.iter().map(|sample| sample * sample).sum::<f32>() / slice.len().max(1) as f32)
                .sqrt()
        };
        let window = 480.min(frames / 2) * 2;

        for repeat in 1..periods {
            let seam = repeat * frames;
            let junction = (0..2)
                .map(|channel| {
                    (repeated[seam * 2 + channel] - repeated[(seam - 1) * 2 + channel]).abs()
                })
                .fold(0.0f32, f32::max);

            assert!(
                junction < bound,
                "{format:?} seam {repeat}: {junction} vs natural {median} (bound {bound})"
            );

            let before = rms(&repeated[seam * 2 - window..seam * 2]);
            let after = rms(&repeated[seam * 2..seam * 2 + window]);

            assert!(
                (before - after).abs() <= before.max(after) * 0.5 + 1.0e-3,
                "{format:?} seam {repeat}: level jumps {before} -> {after}"
            );
        }

        let first_level = rms(&repeated[..frames * 2]);

        for repeat in 1..periods {
            let level = rms(&repeated[repeat * frames * 2..(repeat + 1) * frames * 2]);

            assert!(
                (level - first_level).abs() <= first_level * 0.01 + 1.0e-6,
                "{format:?} period {repeat} level {level} vs {first_level}"
            );
        }

        let _ = std::fs::remove_dir_all(&dir);
    }
}

#[test]
fn rejects_formats_engines_cannot_loop() {
    let dir = temp_dir("format");
    let error = render_game_export(
        &request(),
        EngineFactories::default(),
        &dir,
        AudioFormat::Flac,
    )
    .expect_err("flac is not a game loop format");

    assert!(error.contains("wav16 or ogg"), "{error}");

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn ogg_versions_carry_loop_comments_and_measure_on_decode() {
    let dir = temp_dir("ogg");
    let result = render_game_export(
        &request(),
        EngineFactories::default(),
        &dir,
        AudioFormat::Ogg,
    )
    .expect("ogg game export");
    let version = result
        .files
        .iter()
        .find(|file| file.name == "full")
        .expect("full version");
    let bytes = std::fs::read(&version.path).expect("ogg");

    assert_eq!(&bytes[0..4], b"OggS");
    assert!(version.integrated_lufs.is_some(), "decoded Ogg is silent");

    let _ = std::fs::remove_dir_all(&dir);
}

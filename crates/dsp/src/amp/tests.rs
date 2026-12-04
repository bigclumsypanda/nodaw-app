use serde_json::Value;

use super::conv::{Block, CHUNK};
use super::library::build;
use super::model::Model;

const FIXTURES: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/nam/");

const CASES: &[(&str, f32, &str)] = &[
    ("gen-wavenet-gated", 1.0, "gen-wavenet-gated"),
    ("gen-wavenet-blended", 1.0, "gen-wavenet-blended"),
    ("gen-wavenet-activations", 1.0, "gen-wavenet-activations"),
    ("gen-wavenet-groups", 1.0, "gen-wavenet-groups"),
    ("gen-wavenet-film", 1.0, "gen-wavenet-film"),
    ("gen-wavenet-post-head", 1.0, "gen-wavenet-post-head"),
    ("gen-wavenet-no-layer1x1", 1.0, "gen-wavenet-no-layer1x1"),
    ("gen-wavenet-a1-lite", 1.0, "gen-wavenet-a1-lite"),
    ("gen-wavenet-a2-lite", 1.0, "gen-wavenet-a2-lite"),
    ("gen-lstm", 1.0, "gen-lstm"),
    ("gen-convnet-batchnorm", 1.0, "gen-convnet-batchnorm"),
    ("gen-convnet-bias", 1.0, "gen-convnet-bias"),
    ("gen-linear", 1.0, "gen-linear"),
    ("gen-sequential", 1.0, "gen-sequential"),
    ("core-wavenet", 1.0, "core-wavenet"),
    ("core-lstm", 1.0, "core-lstm"),
    (
        "core-wavenet-condition-dsp",
        1.0,
        "core-wavenet-condition-dsp",
    ),
    (
        "core-wavenet-a2-feature-test",
        1.0,
        "core-wavenet-a2-feature-test",
    ),
    ("core-slimmable-wavenet", 1.0, "core-slimmable-wavenet"),
    ("core-slimmable-container", 1.0, "core-slimmable-container"),
    (
        "core-slimmable-container",
        0.5,
        "core-slimmable-container.slim-0.5",
    ),
    (
        "core-slimmable-container",
        0.1,
        "core-slimmable-container.slim-0.1",
    ),
];

fn floats(name: &str) -> Vec<f32> {
    std::fs::read(format!("{FIXTURES}{name}"))
        .unwrap_or_else(|error| panic!("{name}: {error}"))
        .chunks_exact(4)
        .map(|bytes| f32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]))
        .collect()
}

fn fixture(name: &str) -> Vec<u8> {
    std::fs::read(format!("{FIXTURES}{name}.nam")).expect("fixture")
}

fn render(model: &mut Model, input: &[f32], blocks: &[usize]) -> Vec<f32> {
    let mut block = Block::new(1);
    let mut output = Vec::with_capacity(input.len());
    let mut start = 0;

    for size in blocks.iter().cycle() {
        if start >= input.len() {
            break;
        }

        let n = (*size).min(CHUNK).min(input.len() - start);
        block.row_mut(0)[..n].copy_from_slice(&input[start..start + n]);
        model.process(&block, n);
        output.extend_from_slice(&model.output().row(0)[..n]);
        start += n;
    }

    output
}

#[test]
fn every_fixture_matches_core() {
    let input = floats("input.f32");
    let mut failures = Vec::new();

    for (name, size, reference) in CASES {
        let mut model = build(&fixture(name), *size)
            .unwrap_or_else(|error| panic!("{name}: {error}"))
            .model;
        let expected = floats(&format!("{reference}.ref.f32"));
        let actual = render(&mut model, &input, &[CHUNK, 7, 1, 33, 64, 5]);
        let worst = actual
            .iter()
            .zip(&expected)
            .map(|(actual, expected)| (actual - expected).abs() / expected.abs().max(1.0))
            .fold(0.0f32, f32::max);

        if worst > 1.0e-5 {
            failures.push(format!("{reference}: worst relative error {worst:e}"));
        }
    }

    assert!(failures.is_empty(), "{failures:#?}");
}

#[test]
fn output_does_not_depend_on_block_size() {
    let input = floats("input.f32");

    for name in [
        "gen-wavenet-film",
        "gen-lstm",
        "gen-wavenet-a2-lite",
        "gen-sequential",
    ] {
        let prototype = build(&fixture(name), 1.0).expect("fixture");
        let whole = render(&mut prototype.model.clone(), &input, &[CHUNK]);
        let single = render(&mut prototype.model.clone(), &input, &[1]);
        let mixed = render(&mut prototype.model.clone(), &input, &[3, 64, 17, 1, 40]);
        assert_eq!(whole, single, "{name}");
        assert_eq!(whole, mixed, "{name}");
    }
}

#[test]
fn restoring_the_prewarmed_state_restarts_the_stream() {
    let input = floats("input.f32");
    let prototype = build(&fixture("gen-wavenet-groups"), 1.0).expect("fixture");
    let mut model = prototype.model.clone();
    let first = render(&mut model, &input, &[CHUNK]);
    model.copy_state_from(&prototype.model);
    assert_eq!(render(&mut model, &input, &[CHUNK]), first);
}

fn with_version(version: &str) -> Vec<u8> {
    let mut document: Value = serde_json::from_slice(&fixture("core-wavenet")).expect("json");
    document["version"] = Value::from(version);
    serde_json::to_vec(&document).expect("json")
}

#[test]
fn file_versions_follow_core() {
    for accepted in ["0.5.0", "0.6.3", "0.7.0", "0.7.9"] {
        assert!(build(&with_version(accepted), 1.0).is_ok(), "{accepted}");
    }

    for refused in ["0.4.9", "0.8.0", "1.0.0", "0.7", "v0.7.0", "0.7.0-beta"] {
        assert!(build(&with_version(refused), 1.0).is_err(), "{refused}");
    }
}

#[test]
fn a_wrong_weight_count_is_refused_with_a_reason() {
    let mut document: Value = serde_json::from_slice(&fixture("core-wavenet")).expect("json");
    document["weights"]
        .as_array_mut()
        .expect("weights")
        .push(Value::from(0.5));
    let error = build(&serde_json::to_vec(&document).expect("json"), 1.0)
        .err()
        .expect("refused");
    assert!(error.contains("weights"), "{error}");

    document["weights"]
        .as_array_mut()
        .expect("weights")
        .truncate(10);
    assert!(build(&serde_json::to_vec(&document).expect("json"), 1.0).is_err());
}

#[test]
fn malformed_configs_are_refused() {
    let mut document: Value = serde_json::from_slice(&fixture("core-wavenet")).expect("json");
    document["config"]["layers"][0]["channels"] = Value::from(100_000);
    assert!(build(&serde_json::to_vec(&document).expect("json"), 1.0).is_err());

    let mut document: Value = serde_json::from_slice(&fixture("core-wavenet")).expect("json");
    document["architecture"] = Value::from("Transformer");
    assert!(build(&serde_json::to_vec(&document).expect("json"), 1.0).is_err());

    assert!(build(b"not json", 1.0).is_err());
    assert!(build(
        br#"{"version":"0.7.0","architecture":"Sequential","config":{"models":[]},"weights":[]}"#,
        1.0
    )
    .is_err());
}

#[test]
fn memory_is_claimed_before_anything_is_allocated() {
    let array = |input: usize| {
        serde_json::json!({
            "input_size": input, "condition_size": 1, "channels": 1, "kernel_size": 64,
            "dilations": vec![65_536; 128], "activation": "Tanh", "head_size": 1, "head_bias": false,
        })
    };
    let document = serde_json::json!({
        "version": "0.7.0",
        "architecture": "WaveNet",
        "config": { "layers": [array(1), array(1)], "head_scale": 1.0 },
        "weights": vec![0.0f32; 2 * (1 + 128 * 68 + 1) + 1],
        "sample_rate": 48_000,
    });
    let started = std::time::Instant::now();
    let error = build(&serde_json::to_vec(&document).expect("json"), 1.0)
        .err()
        .expect("refused");
    assert!(error.contains("memory"), "{error}");
    assert!(started.elapsed().as_millis() < 500);
}

#[test]
fn every_container_submodel_must_load_and_sizes_are_reported() {
    let info = build(&fixture("core-slimmable-container"), 1.0)
        .expect("fixture")
        .info;
    assert_eq!(info.sizes, vec![0.33, 0.66]);

    let mut document: Value =
        serde_json::from_slice(&fixture("core-slimmable-container")).expect("json");
    document["config"]["submodels"][0]["model"]["weights"]
        .as_array_mut()
        .expect("weights")
        .pop();
    assert!(
        build(&serde_json::to_vec(&document).expect("json"), 1.0).is_err(),
        "a broken small size fails at import"
    );
}

#[test]
fn the_cpu_budget_follows_the_capture_rate() {
    let lstm = |rate: u32| {
        let hidden = 100;
        serde_json::to_vec(&serde_json::json!({
            "version": "0.7.0",
            "architecture": "LSTM",
            "config": { "num_layers": 1, "input_size": 1, "hidden_size": hidden },
            "weights": vec![0.0f32; 4 * hidden * (hidden + 1) + 4 * hidden + 2 * hidden + hidden + 1],
            "sample_rate": rate,
        }))
        .expect("json")
    };

    assert!(build(&lstm(48_000), 1.0).is_ok());
    assert!(
        build(&lstm(384_000), 1.0).is_err(),
        "eight times the model samples per engine sample"
    );
}

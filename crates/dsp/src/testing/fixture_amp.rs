use crate::plan::InsertPlan;

pub const FIXTURE_AMP_PATH: &str = "@fixture/amp.nam";

pub fn register_fixture_amp() {
    if crate::amp::AmpLibrary::is_registered(FIXTURE_AMP_PATH) {
        return;
    }

    let mut weights: Vec<f32> = (0..49)
        .map(|index| 0.5 * libm::sinf(index as f32 * 0.7))
        .collect();
    weights.push(0.5);
    let document = serde_json::json!({
        "version": "0.7.0",
        "architecture": "WaveNet",
        "config": {
            "layers": [{
                "input_size": 1, "condition_size": 1, "channels": 2, "kernel_size": 3, "dilations": [1, 4],
                "activation": "Tanh", "gated": false, "head_size": 1, "head_bias": true,
            }],
            "head_scale": 0.5,
        },
        "weights": weights,
        "sample_rate": 48000,
        "metadata": { "loudness": -20.0, "input_level_dbu": 12.0 },
    });

    crate::amp::AmpLibrary::register(
        FIXTURE_AMP_PATH,
        &serde_json::to_vec(&document).expect("fixture capture"),
    )
    .expect("fixture capture");
}

pub const FIXTURE_AMP_441_PATH: &str = "@fixture/amp-441.nam";

pub fn register_fixture_amp_441() {
    if crate::amp::AmpLibrary::is_registered(FIXTURE_AMP_441_PATH) {
        return;
    }

    let lstm: Vec<f32> = (0..70)
        .map(|index| 0.6 * libm::sinf(index as f32 * 1.3 + 0.2))
        .collect();
    let cabinet: Vec<f32> = (0..200)
        .map(|index| libm::cosf(index as f32 * 0.4) * libm::expf(-(index as f32) / 40.0))
        .collect();
    let stage = |architecture: &str, config: serde_json::Value, weights: Vec<f32>| {
        serde_json::json!({
            "version": "0.7.0", "architecture": architecture, "config": config,
            "weights": weights, "sample_rate": 44100,
        })
    };
    let document = serde_json::json!({
        "version": "0.7.0",
        "architecture": "Sequential",
        "config": { "models": [
            stage("LSTM", serde_json::json!({ "num_layers": 1, "input_size": 1, "hidden_size": 3 }), lstm),
            stage("Linear", serde_json::json!({ "receptive_field": 200, "bias": false }), cabinet),
        ] },
        "weights": [],
        "sample_rate": 44100,
    });

    crate::amp::AmpLibrary::register(
        FIXTURE_AMP_441_PATH,
        &serde_json::to_vec(&document).expect("fixture capture"),
    )
    .expect("fixture capture");
}

pub(crate) fn amp_plan(path: &str, mix: f32) -> InsertPlan {
    InsertPlan {
        kind: crate::amp::AMP.into(),
        params: crate::fx::params_value(&crate::amp::AmpParams {
            path: path.into(),
            input_db: 6.0,
            output_db: -3.0,
            calibrate: true,
            size: 1.0,
            mix,
            normalise: false,
        }),
    }
}

pub const FIXTURE_CAB_PATH: &str = "@fixture/cab.wav";

pub fn register_fixture_cab() {
    if crate::fx::CabLibrary::is_registered(FIXTURE_CAB_PATH) {
        return;
    }

    let spec = hound::WavSpec {
        channels: 1,
        sample_rate: 48_000,
        bits_per_sample: 32,
        sample_format: hound::SampleFormat::Float,
    };
    let mut cursor = std::io::Cursor::new(Vec::new());
    let mut writer = hound::WavWriter::new(&mut cursor, spec).expect("fixture IR");

    for index in 0..2_000 {
        let time = index as f32;
        let sample = libm::sinf(time * 0.31) * libm::expf(-time / 300.0)
            + if index == 0 { 0.5 } else { 0.0 };
        writer.write_sample(sample).expect("fixture IR");
    }

    writer.finalize().expect("fixture IR");
    crate::fx::CabLibrary::register(FIXTURE_CAB_PATH, &cursor.into_inner(), true)
        .expect("fixture IR");
}

pub(crate) fn cab_plan() -> InsertPlan {
    InsertPlan {
        kind: crate::fx::CAB.into(),
        params: crate::fx::params_value(&crate::fx::CabParams {
            path: FIXTURE_CAB_PATH.into(),
            gain_db: -2.0,
            low_cut_hz: 90.0,
            high_cut_hz: 7_000.0,
            stereo: false,
            mix: 1.0,
        }),
    }
}

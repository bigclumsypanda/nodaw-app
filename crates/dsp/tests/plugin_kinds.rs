use nodaw_dsp::diagnostics::DiagnosticKind;
use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::plan::*;
use nodaw_dsp::sampler::library::PackFileLibrary;

fn clap_params() -> serde_json::Value {
    serde_json::json!({ "pluginId": "org.example.synth", "version": "1.0", "file": "/plugins/synth.clap", "params": { "3": 0.5 } })
}

fn plan(instrument: InstrumentPlan, inserts: Vec<InsertPlan>) -> RenderPlan {
    RenderPlan {
        version: PLAN_VERSION,
        engine: "test".into(),
        gen: 1,
        sample_rate: INTERNAL_SAMPLE_RATE,
        duration_frames: 48_000,
        tempo_map: TempoMap {
            bpm: 120.0,
            changes: Vec::new(),
            meters: None,
        },
        tracks: vec![TrackPlan {
            id: "t".into(),
            instrument,
            gain_db: 0.0,
            pan: 0.0,
            mute: false,
            solo: false,
            bus: "master".into(),
            sends: Vec::new(),
            inserts,
        }],
        buses: Vec::new(),
        master: MasterPlan {
            gain_db: 0.0,
            inserts: Vec::new(),
        },
        events: vec![PlanEvent {
            frame: 0,
            kind: PlanEventKind::NoteOn {
                track: "t".into(),
                id: 1,
                pitch: 60,
                velocity: 100,
                articulation: None,
                glide: false,
            },
        }],
        automation: Vec::new(),
        dependencies: Vec::new(),
        hash: "plugin-kinds".into(),
    }
}

fn ramp(path: &str, frames: usize) -> InstrumentPlan {
    let mut wav = Vec::new();
    let spec = hound::WavSpec {
        channels: 2,
        sample_rate: 48_000,
        bits_per_sample: 32,
        sample_format: hound::SampleFormat::Float,
    };
    let mut writer = hound::WavWriter::new(std::io::Cursor::new(&mut wav), spec).expect("wav");

    for frame in 0..frames {
        writer.write_sample(frame as f32 / 100_000.0).expect("left");
        writer.write_sample(0.0f32).expect("right");
    }

    writer.finalize().expect("wav");
    PackFileLibrary::register(path, &wav).expect("register");

    InstrumentPlan {
        kind: "stem".into(),
        gain_db: 0.0,
        params: serde_json::json!({ "path": path }),
    }
}

#[test]
fn plugin_kinds_without_a_host_are_silent_or_dry_and_reported() {
    let instrument = InstrumentPlan {
        kind: "clap".into(),
        gain_db: 0.0,
        params: clap_params(),
    };
    let mut engine =
        Engine::new(&plan(instrument, Vec::new()), OutputMode::Export).expect("clap track");
    let mut out = vec![0.0f32; 4_800 * 2];

    engine.process(&mut out);
    assert!(out.iter().all(|sample| *sample == 0.0));
    assert!(engine
        .diagnostics()
        .entries()
        .iter()
        .any(|entry| entry.kind == DiagnosticKind::InstrumentSubstituted));

    let insert = InsertPlan {
        kind: "clapFx".into(),
        params: clap_params(),
    };
    let source = ramp("@frozen/test-dry.wav", 4_800);
    let mut dry = Engine::new(&plan(source.clone(), Vec::new()), OutputMode::Export).expect("dry");
    let mut wet = Engine::new(&plan(source, vec![insert]), OutputMode::Export).expect("wet");
    let mut dry_out = vec![0.0f32; 4_800 * 2];
    let mut wet_out = vec![0.0f32; 4_800 * 2];

    dry.process(&mut dry_out);
    wet.process(&mut wet_out);
    assert!(dry_out.iter().any(|sample| *sample != 0.0));
    assert_eq!(dry_out, wet_out, "the unavailable insert passes its input");
    assert!(wet
        .diagnostics()
        .entries()
        .iter()
        .any(|entry| entry.kind == DiagnosticKind::EffectSubstituted));
}

#[test]
fn bad_plugin_params_are_a_plan_error() {
    let mut params = clap_params();

    params["params"] = serde_json::json!({ "cutoff": 0.5 });

    let insert = InsertPlan {
        kind: "clapFx".into(),
        params,
    };

    assert!(Engine::new(
        &plan(ramp("@frozen/test-bad.wav", 10), vec![insert]),
        OutputMode::Export
    )
    .is_err());
}

#[test]
fn a_frozen_stem_follows_the_timeline_through_seeks_and_holds() {
    let stem = ramp("@frozen/test-ramp.wav", 48_000);
    let mut engine = Engine::new(&plan(stem, Vec::new()), OutputMode::Export).expect("stem");
    let mut out = vec![0.0f32; 256 * 2];

    engine.seek(10_000);
    engine.process_held(&mut out);

    assert!(
        out.iter().all(|sample| *sample == 0.0),
        "a held stem is silent"
    );

    engine.process(&mut out);

    let first = out[0] / std::f32::consts::FRAC_1_SQRT_2;

    assert!(
        (first - 0.1).abs() < 1e-3,
        "after a seek to 10 000 the stem plays frame 10 000, got {first}"
    );
}

#[test]
fn a_plugin_state_is_named_by_its_hash() {
    let mut params = clap_params();

    params["stateRef"] = serde_json::json!("ab".repeat(32));

    let instrument = |params: serde_json::Value| InstrumentPlan {
        kind: "clap".into(),
        gain_db: 0.0,
        params,
    };

    assert!(Engine::new(
        &plan(instrument(params.clone()), Vec::new()),
        OutputMode::Export
    )
    .is_ok());

    params["stateRef"] = serde_json::json!("A".repeat(64 * 1024));
    assert!(
        Engine::new(&plan(instrument(params), Vec::new()), OutputMode::Export).is_err(),
        "the plan carries a hash, never the blob"
    );
}

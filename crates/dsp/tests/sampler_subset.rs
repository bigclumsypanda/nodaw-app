use std::path::Path;
use std::sync::Arc;

use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::factories::DefaultInstrumentFactory;
use nodaw_dsp::plan::*;
use nodaw_dsp::sampler::{parse_sfz, sampler_plan};
use nodaw_dsp::traits::EngineFactories;

fn write_wav(path: &Path, frequency: f32, amplitude: f32, frames: usize, rate: u32) {
    let spec = hound::WavSpec {
        channels: 1,
        sample_rate: rate,
        bits_per_sample: 32,
        sample_format: hound::SampleFormat::Float,
    };
    let mut writer = hound::WavWriter::create(path, spec).expect("wav");

    for index in 0..frames {
        let value =
            libm::sinf(index as f32 / rate as f32 * frequency * core::f32::consts::TAU) * amplitude;

        writer.write_sample(value).expect("sample");
    }

    writer.finalize().expect("finalize");
}

fn build_fixture(root: &Path) {
    std::fs::create_dir_all(root).expect("root");
    write_wav(&root.join("soft.wav"), 1_000.0, 0.5, 9_600, 48_000);
    write_wav(&root.join("loud.wav"), 1_000.0, 0.9, 9_600, 48_000);
    write_wav(&root.join("rr1.wav"), 1_500.0, 0.8, 9_600, 48_000);
    write_wav(&root.join("rr2.wav"), 1_500.0, 0.2, 9_600, 48_000);
    write_wav(&root.join("release.wav"), 2_000.0, 0.6, 9_600, 48_000);
    write_wav(&root.join("loop.wav"), 440.0, 0.7, 4_410, 44_100);

    let sfz = r#"
// velocity layers on C4
<region> sample=soft.wav key=60 lovel=1 hivel=63 ampeg_attack=0.001 ampeg_decay=0.05 ampeg_sustain=0 ampeg_release=0.05
<region> sample=loud.wav key=60 lovel=64 hivel=127 ampeg_attack=0.001 ampeg_decay=0.05 ampeg_sustain=0 ampeg_release=0.05
// round robin on D4
<region> sample=rr1.wav key=62 seq_length=2 seq_position=1 ampeg_attack=0.001 ampeg_decay=0.05 ampeg_sustain=0 ampeg_release=0.05
<region> sample=rr2.wav key=62 seq_length=2 seq_position=2 ampeg_attack=0.001 ampeg_decay=0.05 ampeg_sustain=0 ampeg_release=0.05
// release layer on E4
<region> sample=release.wav key=64 trigger=release ampeg_attack=0.001 ampeg_decay=0.05 ampeg_sustain=0 ampeg_release=0.05
// looped tone on F4
<region> sample=loop.wav key=65 loop_mode=loop_continuous loop_start=100 loop_end=2000 ampeg_attack=0.001 ampeg_decay=0.001 ampeg_sustain=1 ampeg_release=0.05
"#;

    std::fs::write(root.join("kit.sfz"), sfz).expect("sfz");
}

fn factories(root: &Path) -> EngineFactories {
    EngineFactories {
        instruments: Arc::new(DefaultInstrumentFactory::new(Some(root.to_path_buf()))),
        effects: EngineFactories::default().effects,
    }
}

fn sampler_plan_for(path: &str, events: Vec<PlanEvent>) -> RenderPlan {
    RenderPlan {
        version: PLAN_VERSION,
        engine: "test".into(),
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
            instrument: sampler_plan(path, 0.0),
            gain_db: 0.0,
            pan: 0.0,
            mute: false,
            solo: false,
            bus: "master".into(),
            sends: Vec::new(),
            inserts: Vec::new(),
        }],
        buses: Vec::new(),
        master: MasterPlan {
            gain_db: 0.0,
            inserts: Vec::new(),
        },
        events,
        automation: Vec::new(),
        dependencies: Vec::new(),
        hash: "sampler-test".into(),
    }
}

fn render(root: &Path, plan: &RenderPlan, frames: usize) -> Vec<f32> {
    let mut engine =
        Engine::with_factories(plan, OutputMode::Export, factories(root)).expect("plan");
    let mut output = vec![0.0f32; frames * 2];
    engine.process(&mut output);

    output
}

fn peak(samples: &[f32]) -> f32 {
    samples
        .iter()
        .fold(0.0f32, |peak, sample| peak.max(sample.abs()))
}

fn rms(samples: &[f32]) -> f32 {
    if samples.is_empty() {
        return 0.0;
    }

    (samples.iter().map(|sample| sample * sample).sum::<f32>() / samples.len() as f32).sqrt()
}

fn window(output: &[f32], from: usize, to: usize) -> Vec<f32> {
    output[from * 2..to * 2]
        .iter()
        .step_by(2)
        .copied()
        .collect()
}

fn note_on(frame: u64, id: u64, pitch: u8, velocity: u8) -> PlanEvent {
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

fn control(frame: u64, controller: u8, value: u8) -> PlanEvent {
    PlanEvent {
        frame,
        kind: PlanEventKind::Control {
            track: "sampler".into(),
            controller,
            value,
        },
    }
}

#[test]
fn sfz_subset_rejects_unsupported_opcodes_and_unsafe_paths() {
    let error = parse_sfz("<region> sample=a.wav cutoff=1200").expect_err("opcode");

    assert!(error.to_string().contains("unsupported opcode"), "{error}");

    let error = parse_sfz("<region> sample=../outside.wav").expect_err("traversal");

    assert!(error.to_string().contains(".."), "{error}");

    let error = parse_sfz("<global> sample=a.wav").expect_err("header");

    assert!(error.to_string().contains("header"), "{error}");
}

#[test]
fn velocity_layers_select_their_samples() {
    let root = tempfile::tempdir().expect("temp");
    build_fixture(root.path());

    let quiet = sampler_plan_for("kit.sfz", vec![note_on(0, 1, 60, 30)]);
    let loud = sampler_plan_for("kit.sfz", vec![note_on(0, 1, 60, 110)]);
    let quiet_peak = peak(&window(&render(root.path(), &quiet, 9_600), 0, 4_800));
    let loud_peak = peak(&window(&render(root.path(), &loud, 9_600), 0, 4_800));

    assert!(quiet_peak > 0.04, "quiet layer is silent: {quiet_peak}");
    assert!(
        loud_peak > quiet_peak * 1.4,
        "velocity layers are not distinct: {quiet_peak} vs {loud_peak}"
    );
}

#[test]
fn round_robin_alternates_between_regions() {
    let root = tempfile::tempdir().expect("temp");
    build_fixture(root.path());

    let plan = sampler_plan_for(
        "kit.sfz",
        vec![
            note_on(0, 1, 62, 100),
            note_off(4_000, 1, 62),
            note_on(9_600, 2, 62, 100),
            note_off(13_600, 2, 62),
        ],
    );
    let output = render(root.path(), &plan, 24_000);
    let first = peak(&window(&output, 0, 4_000));
    let second = peak(&window(&output, 9_600, 13_600));

    assert!(
        first > second * 2.0,
        "round robin did not alternate: {first} vs {second}"
    );
}

#[test]
fn release_trigger_plays_after_note_off() {
    let root = tempfile::tempdir().expect("temp");
    build_fixture(root.path());

    let plan = sampler_plan_for(
        "kit.sfz",
        vec![note_on(0, 1, 64, 100), note_off(2_400, 1, 64)],
    );
    let output = render(root.path(), &plan, 24_000);
    let tail = rms(&window(&output, 2_600, 4_800));

    assert!(tail > 0.02, "release layer did not sound: {tail}");
}

#[test]
fn sustain_pedal_holds_and_releases() {
    let root = tempfile::tempdir().expect("temp");
    build_fixture(root.path());

    let plan = sampler_plan_for(
        "kit.sfz",
        vec![
            note_on(0, 1, 65, 100),
            control(1_200, 64, 127),
            note_off(2_400, 1, 65),
            control(12_000, 64, 0),
        ],
    );
    let output = render(root.path(), &plan, 24_000);
    let held = rms(&window(&output, 6_000, 10_000));
    let released = rms(&window(&output, 18_000, 22_000));

    assert!(held > 0.05, "pedal did not hold the note: {held}");
    assert!(
        released < held * 0.2,
        "pedal release did not stop the note: {held} -> {released}"
    );
}

#[test]
fn sampler_is_block_size_invariant() {
    let root = tempfile::tempdir().expect("temp");
    build_fixture(root.path());

    let plan = sampler_plan_for(
        "kit.sfz",
        vec![
            note_on(0, 1, 60, 100),
            note_off(3_000, 1, 60),
            note_on(6_000, 2, 62, 100),
            note_on(7_000, 3, 65, 90),
            note_off(20_000, 3, 65),
        ],
    );
    let frames = 24_000;
    let single =
        nodaw_dsp::testing::render_block_plan_with(&plan, frames, &[1], factories(root.path()));
    let uniform =
        nodaw_dsp::testing::render_block_plan_with(&plan, frames, &[256], factories(root.path()));
    let jittered = nodaw_dsp::testing::render_block_plan_with(
        &plan,
        frames,
        &[64, 1_000, 7, 333],
        factories(root.path()),
    );

    assert_eq!(
        nodaw_dsp::testing::checksum(&single),
        nodaw_dsp::testing::checksum(&uniform)
    );
    assert_eq!(
        nodaw_dsp::testing::checksum(&uniform),
        nodaw_dsp::testing::checksum(&jittered)
    );
}

#[test]
fn sampler_without_a_content_root_is_a_plan_error() {
    let plan = sampler_plan_for("kit.sfz", vec![note_on(0, 1, 60, 100)]);
    let Err(error) = Engine::new(&plan, OutputMode::Export) else {
        panic!("sampler without a content root must be rejected");
    };

    assert!(error.to_string().contains("content root"), "{error}");
}

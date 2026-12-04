use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::instruments::{
    test_instrument_plan, EnvelopeParams, FilterKind, FilterParams, TEST_SINE,
};
use nodaw_dsp::testing::{checksum, fixture_plan, render_block_plan, render_frames};

const FRAMES: usize = 240_000;

#[test]
fn identical_across_block_plans() {
    let plan = fixture_plan();
    let reference = checksum(&render_frames(&plan, FRAMES, 512));

    for blocks in [
        &[][..],
        &[1][..],
        &[3][..],
        &[64][..],
        &[4096][..],
        &[1, 7, 64, 1024, 33][..],
    ] {
        let hash = checksum(&render_block_plan(&plan, FRAMES, blocks));

        assert_eq!(hash, reference, "block plan {blocks:?} diverged");
    }
}

#[test]
fn identical_across_engines_and_runs() {
    let plan = fixture_plan();
    let first = checksum(&render_frames(&plan, FRAMES, 256));
    let second = checksum(&render_frames(&plan, FRAMES, 256));

    assert_eq!(first, second);

    let mut engine = Engine::new(&plan, OutputMode::Export).expect("fixture plan");
    let mut buffer = vec![0.0f32; FRAMES * 2];
    engine.process(&mut buffer);

    assert_eq!(checksum(&buffer), first);
}

#[test]
fn seek_resets_deterministically() {
    let plan = fixture_plan();
    let mut engine = Engine::new(&plan, OutputMode::Export).expect("fixture plan");
    let mut first = vec![0.0f32; 24_000 * 2];
    engine.process(&mut first);
    engine.seek(9_600);
    let mut first_tail = vec![0.0f32; 24_000 * 2];
    engine.process(&mut first_tail);
    engine.seek(9_600);
    let mut second_tail = vec![0.0f32; 24_000 * 2];
    engine.process(&mut second_tail);

    assert_eq!(checksum(&first_tail), checksum(&second_tail));
    assert!(first.iter().any(|sample| *sample != 0.0));
}

#[test]
fn seek_into_silence_leaves_no_hanging_voices() {
    use nodaw_dsp::plan::*;

    let plan = RenderPlan {
        version: PLAN_VERSION,
        engine: "test".into(),
        gen: 1,
        sample_rate: INTERNAL_SAMPLE_RATE,
        duration_frames: 96_000,
        tempo_map: TempoMap {
            bpm: 120.0,
            changes: Vec::new(),
            meters: None,
        },
        tracks: vec![TrackPlan {
            id: "sine".into(),
            instrument: test_instrument_plan(
                TEST_SINE,
                0.0,
                EnvelopeParams {
                    attack_s: 0.01,
                    decay_s: 0.1,
                    sustain: 0.5,
                    release_s: 0.3,
                },
                FilterParams {
                    kind: FilterKind::None,
                    cutoff_hz: 10_000.0,
                    resonance: 0.7,
                },
            ),
            gain_db: 0.0,
            pan: 0.0,
            mute: false,
            solo: false,
            bus: "main".into(),
            sends: Vec::new(),
            inserts: Vec::new(),
        }],
        buses: vec![BusPlan {
            id: "main".into(),
            gain_db: 0.0,
            pan: 0.0,
            mute: false,
            output: "master".into(),
            inserts: Vec::new(),
        }],
        master: MasterPlan {
            gain_db: 0.0,
            inserts: Vec::new(),
        },
        events: vec![
            PlanEvent {
                frame: 0,
                kind: PlanEventKind::NoteOn {
                    id: 0,
                    track: "sine".into(),
                    pitch: 69,
                    velocity: 100,
                    articulation: None,
                    glide: false,
                },
            },
            PlanEvent {
                frame: 12_000,
                kind: PlanEventKind::NoteOff {
                    id: 0,
                    track: "sine".into(),
                    pitch: 69,
                },
            },
        ],
        automation: Vec::new(),
        dependencies: Vec::new(),
        hash: "test-plan".into(),
    };
    let mut engine = Engine::new(&plan, OutputMode::Export).expect("plan");
    let mut head = vec![0.0f32; 24_000 * 2];
    engine.process(&mut head);
    engine.seek(48_000);
    let mut tail = vec![0.0f32; 24_000 * 2];
    engine.process(&mut tail);
    let peak = tail
        .iter()
        .fold(0.0f32, |peak, sample| peak.max(sample.abs()));

    let head_peak = head
        .iter()
        .fold(0.0f32, |peak, sample| peak.max(sample.abs()));
    assert!(head_peak > 0.1, "head peak {head_peak}");
    assert!(peak < 1.0e-6, "seek left hanging voices: peak {peak}");
}

#[test]
fn meters_track_peaks_and_reset() {
    let plan = fixture_plan();
    let mut engine = Engine::new(&plan, OutputMode::Export).expect("plan");
    let mut buffer = vec![0.0f32; 24_000 * 2];
    engine.process(&mut buffer);

    let meters = engine.meters();

    assert_eq!(meters.len(), plan.tracks.len() + 2);
    assert!(meters[0] > 0.0, "track meter stayed silent");
    assert!(
        meters[meters.len() - 2] > 0.0,
        "master left meter stayed silent"
    );
    assert!(
        meters[meters.len() - 1] > 0.0,
        "master right meter stayed silent"
    );

    engine.reset_meters();

    assert!(engine.meters().iter().all(|peak| *peak == 0.0));
}

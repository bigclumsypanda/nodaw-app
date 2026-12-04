use assert_no_alloc::AllocDisabler;
use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::fx::*;
use nodaw_dsp::instruments::{
    test_instrument_plan, EnvelopeParams, FilterKind, FilterParams, TEST_SINE,
};
use nodaw_dsp::plan::*;

#[global_allocator]
static ALLOCATOR: AllocDisabler = AllocDisabler;

const FRAMES: u64 = 48_000;
const START: u64 = 16_000;

fn insert<T: serde::Serialize>(kind: &str, params: T) -> InsertPlan {
    InsertPlan {
        kind: kind.into(),
        params: serde_json::to_value(params).expect("params"),
    }
}

fn effects() -> Vec<InsertPlan> {
    vec![
        insert(
            COMPRESSOR,
            CompressorParams {
                threshold_db: -20.0,
                ratio: 8.0,
                attack_ms: 1.0,
                ..CompressorParams::default()
            },
        ),
        insert(
            PEQ,
            PeqParams {
                bands: vec![
                    PeqBand {
                        shape: PeqShape::Peak,
                        hz: 440.0,
                        gain_db: 0.0,
                        q: 1.0,
                    },
                    PeqBand {
                        shape: PeqShape::Peak,
                        hz: 4_000.0,
                        gain_db: 12.0,
                        q: 2.0,
                    },
                ],
            },
        ),
        insert(
            DELAY,
            DelayFxParams {
                frames: 4_800,
                feedback: 0.2,
                mix: 0.3,
                ..DelayFxParams::default()
            },
        ),
        insert(
            SATURATION,
            SaturationParams {
                drive_db: 6.0,
                ..SaturationParams::default()
            },
        ),
        insert(
            CHORUS,
            ChorusParams {
                depth_ms: 1.0,
                ..ChorusParams::default()
            },
        ),
        insert(
            TREMOLO,
            TremoloParams {
                depth: 0.0,
                ..TremoloParams::default()
            },
        ),
        insert(
            REVERB,
            ReverbParams {
                mix: 0.0,
                ..ReverbParams::default()
            },
        ),
    ]
}

fn plan(automation: Vec<AutomationLane>) -> RenderPlan {
    RenderPlan {
        version: PLAN_VERSION,
        engine: "effect-automation".into(),
        gen: 1,
        sample_rate: INTERNAL_SAMPLE_RATE,
        duration_frames: FRAMES,
        tempo_map: TempoMap {
            bpm: 120.0,
            changes: Vec::new(),
            meters: None,
        },
        tracks: vec![TrackPlan {
            id: "tone".into(),
            instrument: test_instrument_plan(
                TEST_SINE,
                -6.0,
                EnvelopeParams {
                    attack_s: 0.002,
                    decay_s: 0.0,
                    sustain: 1.0,
                    release_s: 0.05,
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
            bus: "master".into(),
            sends: Vec::new(),
            inserts: effects(),
        }],
        buses: Vec::new(),
        master: MasterPlan {
            gain_db: 0.0,
            inserts: Vec::new(),
        },
        events: vec![PlanEvent {
            frame: 0,
            kind: PlanEventKind::NoteOn {
                track: "tone".into(),
                id: 1,
                pitch: 69,
                velocity: 100,
                articulation: None,
                glide: false,
            },
        }],
        automation,
        dependencies: Vec::new(),
        hash: "effect-automation".into(),
    }
}

fn lane(slot: u8, param: AutomationParam, from: f32, to: f32) -> AutomationLane {
    let point = |frame, value| AutomationPoint {
        frame,
        value,
        shape: AutomationShape::Linear,
    };

    AutomationLane {
        scope: None,
        track: "tone".into(),
        target: AutomationTarget::Insert { slot, param },
        points: vec![point(START, from), point(FRAMES, to)],
    }
}

fn render(plan: &RenderPlan, block: usize) -> Vec<f32> {
    let mut engine = Engine::new(plan, OutputMode::Export).expect("plan");
    let mut output = vec![0.0f32; FRAMES as usize * 2];

    for chunk in output.chunks_mut(block * 2) {
        engine.process(chunk);
    }

    output
}

fn rms(output: &[f32], from: u64, to: u64) -> f32 {
    let window = &output[from as usize * 2..to as usize * 2];

    (window.iter().map(|value| value * value).sum::<f32>() / window.len() as f32).sqrt()
}

#[test]
fn every_automated_effect_plays_the_plan_until_its_lane_and_moves_after() {
    let still = render(&plan(Vec::new()), 512);
    let lanes = [
        lane(0, AutomationParam::ThresholdDb, -20.0, -50.0),
        lane(0, AutomationParam::Ratio, 8.0, 1.0),
        lane(0, AutomationParam::Mix, 1.0, 0.0),
        lane(1, AutomationParam::BandGainDb { band: 0 }, 0.0, 12.0),
        lane(1, AutomationParam::BandHz { band: 1 }, 4_000.0, 500.0),
        lane(2, AutomationParam::Mix, 0.3, 1.0),
        lane(2, AutomationParam::Feedback, 0.2, 0.9),
        lane(3, AutomationParam::DriveDb, 6.0, 24.0),
        lane(3, AutomationParam::Mix, 1.0, 0.3),
        lane(4, AutomationParam::Depth, 1.0, 18.0),
        lane(4, AutomationParam::Mix, 0.35, 1.0),
        lane(5, AutomationParam::Depth, 0.0, 1.0),
        lane(6, AutomationParam::Mix, 0.0, 1.0),
    ];

    for automated in lanes {
        let name = format!("{:?}", automated.target);
        let moved = render(&plan(vec![automated]), 512);
        let before = START as usize * 2;

        assert_eq!(
            moved[..before],
            still[..before],
            "{name}: the plan value before the lane"
        );
        assert_ne!(
            moved[before..],
            still[before..],
            "{name}: the lane moves the effect"
        );
    }
}

#[test]
fn lanes_move_the_effects_the_way_they_name() {
    let louder = |automated: AutomationLane| {
        let moved = render(&plan(vec![automated]), 512);
        let still = render(&plan(Vec::new()), 512);
        let tail = FRAMES - 1_200;

        rms(&moved, tail, FRAMES) / rms(&still, tail, FRAMES)
    };

    assert!(louder(lane(0, AutomationParam::ThresholdDb, -20.0, -50.0)) < 0.5);
    assert!(louder(lane(1, AutomationParam::BandGainDb { band: 0 }, 0.0, 12.0)) > 1.4);
    assert!(louder(lane(1, AutomationParam::BandHz { band: 1 }, 4_000.0, 440.0)) > 1.4);
    assert!(louder(lane(5, AutomationParam::Depth, 0.0, 1.0)) < 0.9);
}

#[test]
fn effect_lanes_render_the_same_for_any_block_size_without_allocating() {
    let automated = plan(vec![
        lane(0, AutomationParam::ThresholdDb, -20.0, -40.0),
        lane(1, AutomationParam::BandHz { band: 1 }, 4_000.0, 300.0),
        lane(2, AutomationParam::Feedback, 0.2, 0.8),
        lane(3, AutomationParam::DriveDb, 6.0, 18.0),
        lane(4, AutomationParam::Depth, 1.0, 12.0),
        lane(5, AutomationParam::Depth, 0.0, 0.8),
    ]);

    assert_eq!(render(&automated, 512), render(&automated, 37));

    let mut engine = Engine::new(&automated, OutputMode::Export).expect("plan");
    let mut buffer = vec![0.0f32; 256 * 2];

    assert_no_alloc::assert_no_alloc(|| {
        for _ in 0..(FRAMES as usize / 256) {
            engine.process(&mut buffer);
        }
    });
}

#[test]
fn the_spectrum_tap_records_one_inserts_input_and_output_without_allocating() {
    let mut engine = Engine::new(&plan(Vec::new()), OutputMode::Export).expect("plan");
    let mut buffer = vec![0.0f32; 256 * 2];

    engine.set_spectrum_tap(Some((0, 1)));
    assert_no_alloc::assert_no_alloc(|| {
        for _ in 0..32 {
            engine.process(&mut buffer);
        }
    });

    let tap = engine.spectrum_tap();
    let level = |ring: &[f32]| {
        (ring.iter().map(|value| value * value).sum::<f32>() / ring.len() as f32).sqrt()
    };

    assert_eq!(tap.written(), 32 * 256);
    assert!(level(tap.pre()) > 0.01, "the compressed tone before the EQ");
    assert!(
        (level(tap.post()) / level(tap.pre()) - 1.0).abs() < 0.05,
        "a flat band leaves it"
    );

    engine.set_spectrum_tap(Some((0, 5)));
    assert_eq!(
        engine.spectrum_tap().written(),
        0,
        "another insert starts empty"
    );
    engine.set_spectrum_tap(None);
    engine.process(&mut buffer);
    assert_eq!(engine.spectrum_tap().written(), 0);
}

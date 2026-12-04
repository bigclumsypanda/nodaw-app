use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::fx::{ChannelFilterMode, ChannelFilterParams, FILTER};
use nodaw_dsp::instruments::{
    test_instrument_plan, EnvelopeParams, FilterKind, FilterParams, TEST_SINE,
};
use nodaw_dsp::plan::*;

const FRAMES: u64 = 96_000;

fn point(frame: u64, value: f32) -> AutomationPoint {
    AutomationPoint {
        frame,
        value,
        shape: AutomationShape::Linear,
    }
}

fn plan(
    pitch: u8,
    inserts: Vec<InsertPlan>,
    sends: Vec<SendPlan>,
    buses: Vec<BusPlan>,
    automation: Vec<AutomationLane>,
) -> RenderPlan {
    RenderPlan {
        version: PLAN_VERSION,
        engine: "automation".into(),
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
            sends,
            inserts,
        }],
        buses,
        master: MasterPlan {
            gain_db: 0.0,
            inserts: Vec::new(),
        },
        events: vec![
            PlanEvent {
                frame: 0,
                kind: PlanEventKind::NoteOn {
                    track: "tone".into(),
                    id: 1,
                    pitch,
                    velocity: 100,
                    articulation: None,
                    glide: false,
                },
            },
            PlanEvent {
                frame: FRAMES - 960,
                kind: PlanEventKind::NoteOff {
                    track: "tone".into(),
                    id: 1,
                    pitch,
                },
            },
        ],
        automation,
        dependencies: Vec::new(),
        hash: "automation".into(),
    }
}

fn render(plan: &RenderPlan, frames: usize, seek: Option<u64>) -> Vec<f32> {
    let mut engine = Engine::new(plan, OutputMode::Export).expect("plan");

    if let Some(frame) = seek {
        engine.seek(frame);
    }

    let mut output = vec![0.0f32; frames * 2];

    for chunk in output.chunks_mut(512) {
        engine.process(chunk);
    }

    output
}

fn rms(output: &[f32], from: usize, to: usize) -> f32 {
    let window = &output[from * 2..to * 2];

    (window.iter().map(|value| value * value).sum::<f32>() / window.len() as f32).sqrt()
}

fn lane(target: AutomationTarget, points: Vec<AutomationPoint>) -> AutomationLane {
    AutomationLane {
        scope: None,
        track: "tone".into(),
        target,
        points,
    }
}

#[test]
fn a_negative_fader_lane_is_played() {
    let plain = render(
        &plan(69, Vec::new(), Vec::new(), Vec::new(), Vec::new()),
        48_000,
        None,
    );
    let quieter = render(
        &plan(
            69,
            Vec::new(),
            Vec::new(),
            Vec::new(),
            vec![lane(AutomationTarget::GainDb, vec![point(0, -20.0)])],
        ),
        48_000,
        None,
    );
    let ratio = rms(&quieter, 24_000, 48_000) / rms(&plain, 24_000, 48_000);

    assert!((ratio - 0.1).abs() < 0.01, "{ratio}");
}

#[test]
fn an_insert_lane_sweeps_a_channel_filter_open() {
    let filter = InsertPlan {
        kind: FILTER.into(),
        params: serde_json::to_value(ChannelFilterParams {
            mode: ChannelFilterMode::Lowpass,
            cutoff_hz: 20_000.0,
            resonance: 0.707,
            mix: 1.0,
        })
        .expect("params"),
    };
    let sweep = lane(
        AutomationTarget::Insert {
            slot: 0,
            param: AutomationParam::CutoffHz,
        },
        vec![
            point(0, 100.0),
            point(48_000, 100.0),
            point(72_000, 18_000.0),
        ],
    );
    let output = render(
        &plan(81, vec![filter], Vec::new(), Vec::new(), vec![sweep]),
        FRAMES as usize,
        None,
    );
    let closed = rms(&output, 24_000, 48_000);
    let open = rms(&output, 76_000, 90_000);

    assert!(closed < open * 0.1, "closed {closed} open {open}");
}

fn bus_plan() -> BusPlan {
    BusPlan {
        id: "fx".into(),
        gain_db: 0.0,
        pan: 0.0,
        mute: false,
        output: "master".into(),
        inserts: Vec::new(),
    }
}

#[test]
fn a_send_lane_moves_the_send() {
    let bus = bus_plan();
    let send = SendPlan {
        bus: "fx".into(),
        gain_db: -90.0,
    };
    let silent = render(
        &plan(
            69,
            Vec::new(),
            vec![send.clone()],
            vec![bus.clone()],
            Vec::new(),
        ),
        48_000,
        None,
    );
    let louder = render(
        &plan(
            69,
            Vec::new(),
            vec![send],
            vec![bus],
            vec![lane(
                AutomationTarget::SendDb { slot: 0 },
                vec![point(0, 0.0)],
            )],
        ),
        48_000,
        None,
    );

    let reference = render(
        &plan(
            69,
            Vec::new(),
            vec![SendPlan {
                bus: "fx".into(),
                gain_db: 0.0,
            }],
            vec![bus_plan()],
            Vec::new(),
        ),
        48_000,
        None,
    );
    let ratio = rms(&louder, 24_000, 48_000) / rms(&reference, 24_000, 48_000);

    assert!(rms(&louder, 24_000, 48_000) > rms(&silent, 24_000, 48_000) * 1.5);
    assert!((ratio - 1.0).abs() < 0.01, "{ratio}");
}

#[test]
fn a_seek_into_a_segment_plays_the_interpolated_value() {
    let mut faded = plan(
        69,
        Vec::new(),
        Vec::new(),
        Vec::new(),
        vec![lane(
            AutomationTarget::GainDb,
            vec![point(0, -40.0), point(96_000, 0.0)],
        )],
    );

    faded.events[0].frame = 48_000;

    let from_start = render(&faded, 52_800, None);
    let after_seek = render(&faded, 4_800, Some(48_000));
    let expected = rms(&from_start, 48_000, 52_800);
    let heard = rms(&after_seek, 0, 4_800);

    assert!(
        (heard / expected - 1.0).abs() < 0.05,
        "heard {heard} expected {expected}"
    );
}

#[test]
fn lanes_on_missing_slots_are_refused() {
    let lanes = vec![lane(
        AutomationTarget::Insert {
            slot: 2,
            param: AutomationParam::Mix,
        },
        vec![point(0, 0.5)],
    )];

    assert!(validate_plan(&plan(69, Vec::new(), Vec::new(), Vec::new(), lanes)).is_err());
}

#[test]
fn plugin_parameter_lanes_per_insert_are_bounded() {
    let filter = InsertPlan {
        kind: FILTER.into(),
        params: serde_json::to_value(ChannelFilterParams::default()).expect("params"),
    };
    let lanes = |count: u32| {
        (0..count)
            .map(|id| {
                lane(
                    AutomationTarget::Insert {
                        slot: 0,
                        param: AutomationParam::PluginParam { id },
                    },
                    vec![point(0, 0.5)],
                )
            })
            .collect::<Vec<_>>()
    };
    let limit = validate::MAX_PLUGIN_PARAM_LANES as u32;

    assert!(validate_plan(&plan(
        69,
        vec![filter.clone()],
        Vec::new(),
        Vec::new(),
        lanes(limit)
    ))
    .is_ok());
    assert!(validate_plan(&plan(
        69,
        vec![filter],
        Vec::new(),
        Vec::new(),
        lanes(limit + 1)
    ))
    .is_err());
}

#[test]
fn a_seek_back_before_an_insert_lane_restores_the_plan_value() {
    let filter = InsertPlan {
        kind: FILTER.into(),
        params: serde_json::to_value(ChannelFilterParams {
            mode: ChannelFilterMode::Lowpass,
            cutoff_hz: 20_000.0,
            resonance: 0.707,
            mix: 1.0,
        })
        .expect("params"),
    };
    let closing = lane(
        AutomationTarget::Insert {
            slot: 0,
            param: AutomationParam::CutoffHz,
        },
        vec![point(48_000, 100.0)],
    );
    let plan = plan(81, vec![filter], Vec::new(), Vec::new(), vec![closing]);
    let mut engine = Engine::new(&plan, OutputMode::Export).expect("plan");
    let mut output = vec![0.0f32; 72_000 * 2];

    for chunk in output.chunks_mut(512) {
        engine.process(chunk);
    }

    assert!(
        rms(&output, 60_000, 72_000) < 0.01,
        "the lane closed the filter"
    );

    engine.seek(0);
    engine.chase(&[nodaw_dsp::engine::ChaseEvent::NoteOn {
        track: 0,
        id: 1,
        pitch: 81,
        velocity: 100,
        articulation: Articulation::Normal,
    }]);

    let mut again = vec![0.0f32; 24_000 * 2];

    for chunk in again.chunks_mut(512) {
        engine.process(chunk);
    }

    assert!(
        rms(&again, 12_000, 24_000) > 0.05,
        "{}",
        rms(&again, 12_000, 24_000)
    );
}

fn grouped(
    inserts: Vec<InsertPlan>,
    master_inserts: Vec<InsertPlan>,
    automation: Vec<AutomationLane>,
) -> RenderPlan {
    let mut plan = plan(
        69,
        Vec::new(),
        Vec::new(),
        vec![BusPlan {
            id: "group".into(),
            inserts,
            ..bus_plan()
        }],
        automation,
    );

    plan.tracks[0].bus = "group".into();
    plan.master.inserts = master_inserts;
    plan
}

fn owned(scope: LaneScope, owner: &str, target: AutomationTarget, value: f32) -> AutomationLane {
    AutomationLane {
        scope: Some(scope),
        track: owner.into(),
        target,
        points: vec![point(0, value)],
    }
}

#[test]
fn a_bus_and_the_master_follow_their_fader_lanes() {
    let plain = render(&grouped(Vec::new(), Vec::new(), Vec::new()), 48_000, None);
    let bus = render(
        &grouped(
            Vec::new(),
            Vec::new(),
            vec![owned(
                LaneScope::Bus,
                "group",
                AutomationTarget::GainDb,
                -20.0,
            )],
        ),
        48_000,
        None,
    );
    let master = render(
        &grouped(
            Vec::new(),
            Vec::new(),
            vec![owned(
                LaneScope::Master,
                "master",
                AutomationTarget::GainDb,
                -20.0,
            )],
        ),
        48_000,
        None,
    );

    for quieter in [&bus, &master] {
        let ratio = rms(quieter, 24_000, 48_000) / rms(&plain, 24_000, 48_000);

        assert!((ratio - 0.1).abs() < 0.01, "{ratio}");
    }
}

#[test]
fn a_master_insert_lane_closes_its_filter() {
    let filter = InsertPlan {
        kind: FILTER.into(),
        params: serde_json::to_value(ChannelFilterParams {
            mode: ChannelFilterMode::Lowpass,
            cutoff_hz: 20_000.0,
            ..ChannelFilterParams::default()
        })
        .expect("params"),
    };
    let open = render(
        &grouped(Vec::new(), vec![filter.clone()], Vec::new()),
        48_000,
        None,
    );
    let closed = render(
        &grouped(
            Vec::new(),
            vec![filter],
            vec![owned(
                LaneScope::Master,
                "master",
                AutomationTarget::Insert {
                    slot: 0,
                    param: AutomationParam::CutoffHz,
                },
                40.0,
            )],
        ),
        48_000,
        None,
    );

    assert!(rms(&closed, 24_000, 48_000) < rms(&open, 24_000, 48_000) * 0.05);
}

#[test]
fn bus_and_master_lanes_reach_only_what_they_have() {
    let send = owned(
        LaneScope::Bus,
        "group",
        AutomationTarget::SendDb { slot: 0 },
        -6.0,
    );
    let unknown = owned(LaneScope::Bus, "nowhere", AutomationTarget::GainDb, -6.0);
    let missing_slot = owned(
        LaneScope::Master,
        "master",
        AutomationTarget::Insert {
            slot: 0,
            param: AutomationParam::Mix,
        },
        0.5,
    );

    for lanes in [vec![send], vec![unknown], vec![missing_slot]] {
        assert!(validate_plan(&grouped(Vec::new(), Vec::new(), lanes)).is_err());
    }
}

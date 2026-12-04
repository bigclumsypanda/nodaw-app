use nodaw_dsp::export::{encode_wav_16, render_loop, LoopExportOptions, LoopPolicy};
use nodaw_dsp::plan::*;

const PERIOD: u64 = 48_000;

fn loop_plan() -> RenderPlan {
    RenderPlan {
        version: PLAN_VERSION,
        engine: "loop-test".into(),
        gen: 1,
        sample_rate: INTERNAL_SAMPLE_RATE,
        duration_frames: PERIOD,
        tempo_map: TempoMap {
            bpm: 120.0,
            changes: Vec::new(),
            meters: None,
        },
        tracks: vec![TrackPlan {
            id: "tone".into(),
            instrument: InstrumentPlan {
                kind: "testSine".into(),
                gain_db: 0.0,
                params: serde_json::json!({
                    "envelope": { "attackS": 0.001, "decayS": 0.01, "sustain": 1.0, "releaseS": 0.05 },
                    "filter": { "kind": "lowpass", "cutoffHz": 8000.0, "resonance": 0.7 }
                }),
            },
            gain_db: -6.0,
            pan: 0.0,
            mute: false,
            solo: false,
            bus: "master".into(),
            sends: Vec::new(),
            inserts: vec![InsertPlan {
                kind: "delay".into(),
                params: serde_json::json!({
                    "frames": 12_000,
                    "feedback": 0.5,
                    "mix": 0.4,
                    "damping": 0.3,
                    "pingPong": false
                }),
            }],
        }],
        buses: Vec::new(),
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
                    pitch: 69,
                    velocity: 100,
                    articulation: None,
                    glide: false,
                },
            },
            PlanEvent {
                frame: PERIOD - 1,
                kind: PlanEventKind::NoteOff {
                    track: "tone".into(),
                    id: 1,
                    pitch: 69,
                },
            },
        ],
        automation: Vec::new(),
        dependencies: Vec::new(),
        hash: "loop-test".into(),
    }
}

fn pad_plan() -> RenderPlan {
    serde_json::from_str(include_str!("fixtures/pad_loop_plan.json")).expect("pad plan fixture")
}

#[test]
fn spectrally_matched_material_is_crossfaded_and_reports_the_written_junction() {
    let exported = render_loop(&pad_plan(), 0, 460_800, LoopExportOptions::default())
        .expect("pad loop renders");

    assert!(exported.steady_state, "level and spectrum should settle");
    assert_eq!(exported.policy, LoopPolicy::Crossfade);
    assert!(
        exported.seam.period_rms > 0.01,
        "the synth does not repeat sample-wise: {}",
        exported.seam.period_rms
    );

    let frames = exported.samples.len() / 2;
    let written_junction = (0..2)
        .map(|channel| {
            (exported.samples[channel] - exported.samples[(frames - 1) * 2 + channel]).abs()
        })
        .fold(0.0f32, f32::max);

    assert!(
        (exported.seam.junction_delta - written_junction).abs() < 1.0e-6,
        "reported junction {} is not the written file's {}",
        exported.seam.junction_delta,
        written_junction
    );
    assert!(
        exported.seam.junction_delta <= exported.seam.natural_step * 1.5 + 0.01,
        "junction {} vs natural step {}",
        exported.seam.junction_delta,
        exported.seam.natural_step
    );
}

#[test]
fn steady_state_loop_converges_and_seams_cleanly() {
    let plan = loop_plan();
    let exported = render_loop(&plan, 0, PERIOD, LoopExportOptions::default()).expect("loop");

    assert!(exported.steady_state, "state did not settle");
    assert_eq!(exported.policy, LoopPolicy::SteadyState);
    assert_eq!(exported.samples.len(), PERIOD as usize * 2);
    assert!(exported.periods_rendered >= 2);
    assert!(
        exported.seam.period_rms < 0.02,
        "period rms {}",
        exported.seam.period_rms
    );
    assert!(
        exported.seam.junction_delta < 0.05,
        "seam delta {}",
        exported.seam.junction_delta
    );
    assert!(
        (exported.seam.junction_delta - exported.seam.natural_step).abs() < 0.02,
        "steady junction {} differs from the natural step {}",
        exported.seam.junction_delta,
        exported.seam.natural_step
    );
    assert!(exported.samples.iter().all(|sample| sample.is_finite()));
}

#[test]
fn crossfade_policy_is_reported_and_smooths_the_junction() {
    const SHORT_PERIOD: u64 = 12_000;
    let mut plan = loop_plan();

    plan.duration_frames = SHORT_PERIOD;

    if let Some(PlanEvent { frame, .. }) = plan.events.get_mut(1) {
        *frame = SHORT_PERIOD - 1;
    }

    plan.tracks[0].inserts[0].params = serde_json::json!({
        "frames": 20_000,
        "feedback": 0.72,
        "mix": 0.5,
        "damping": 0.2,
        "pingPong": false
    });
    let exported = render_loop(
        &plan,
        0,
        SHORT_PERIOD,
        LoopExportOptions {
            warmup_periods: 1,
            max_periods: 1,
        },
    )
    .expect("loop");

    assert!(!exported.steady_state);
    assert_eq!(exported.policy, LoopPolicy::Crossfade);
    assert!(
        exported.seam.period_rms > 0.0,
        "crossfade reported a vacuous period rms"
    );
    assert!(
        exported.seam.junction_delta <= exported.seam.natural_step * 1.5 + 0.01,
        "crossfaded junction {} vs natural step {}",
        exported.seam.junction_delta,
        exported.seam.natural_step
    );
}

fn sustained_plan() -> RenderPlan {
    let mut plan = loop_plan();

    if let Some(PlanEvent {
        kind: PlanEventKind::NoteOff { .. },
        ..
    }) = plan.events.last_mut()
    {
        plan.events.last_mut().unwrap().frame = PERIOD;
    }

    plan.events.insert(
        1,
        PlanEvent {
            frame: 0,
            kind: PlanEventKind::NoteOn {
                track: "tone".into(),
                id: 2,
                pitch: 57,
                velocity: 90,
                articulation: None,
                glide: false,
            },
        },
    );
    plan.events.push(PlanEvent {
        frame: PERIOD,
        kind: PlanEventKind::NoteOff {
            track: "tone".into(),
            id: 2,
            pitch: 57,
        },
    });

    plan
}

#[test]
fn sustained_notes_released_on_the_boundary_converge() {
    let plan = sustained_plan();
    let exported = render_loop(&plan, 0, PERIOD, LoopExportOptions::default()).expect("loop");

    assert!(
        exported.steady_state,
        "sustained material never converged (periods {}, rms {})",
        exported.periods_rendered, exported.seam.period_rms
    );
    assert_eq!(exported.policy, LoopPolicy::SteadyState);
    assert!(
        exported.seam.period_rms < 0.02,
        "period rms {}",
        exported.seam.period_rms
    );
    assert!(
        (exported.seam.junction_delta - exported.seam.natural_step).abs() < 0.02,
        "sustained junction {} vs natural step {}",
        exported.seam.junction_delta,
        exported.seam.natural_step
    );
}

#[test]
fn wav_carries_smpl_loop_metadata() {
    let plan = loop_plan();
    let exported = render_loop(&plan, 0, PERIOD, LoopExportOptions::default()).expect("loop");
    let wav = encode_wav_16(&exported.samples, 48_000, Some(PERIOD as u32));

    assert_eq!(&wav[0..4], b"RIFF");
    assert_eq!(&wav[8..12], b"WAVE");
    let find = |marker: &[u8]| {
        wav.windows(4)
            .position(|window| window == marker)
            .expect("chunk")
    };
    let smpl = find(b"smpl");
    let data = find(b"data");
    let loop_start = u32::from_le_bytes(wav[smpl + 52..smpl + 56].try_into().unwrap());
    let loop_end = u32::from_le_bytes(wav[smpl + 56..smpl + 60].try_into().unwrap());
    let data_bytes = u32::from_le_bytes(wav[data + 4..data + 8].try_into().unwrap());

    assert_eq!(loop_start, 0);
    assert_eq!(loop_end, PERIOD as u32);
    assert_eq!(data_bytes, exported.samples.len() as u32 * 2);
    assert_eq!(wav.len(), data + 8 + data_bytes as usize);
}

#[test]
fn decoded_loop_plays_without_a_click_at_the_junction() {
    let plan = loop_plan();
    let exported = render_loop(&plan, 0, PERIOD, LoopExportOptions::default()).expect("loop");
    let wav = encode_wav_16(&exported.samples, 48_000, Some(PERIOD as u32));
    let data = wav
        .windows(4)
        .position(|window| window == b"data")
        .expect("data")
        + 8;
    let samples: Vec<f32> = wav[data..]
        .chunks_exact(2)
        .map(|pair| i16::from_le_bytes([pair[0], pair[1]]) as f32 / 32_767.0)
        .collect();
    let frames = samples.len() / 2;
    let mut steps: Vec<f32> = Vec::with_capacity(frames);

    for index in 1..frames {
        steps.push((samples[index * 2] - samples[(index - 1) * 2]).abs());
    }

    steps.sort_by(f32::total_cmp);
    let median = steps[steps.len() / 2];
    let junction_worst = (0..2)
        .map(|channel| (samples[channel] - samples[(frames - 1) * 2 + channel]).abs())
        .fold(0.0f32, f32::max);

    assert!(
        junction_worst < (median * 4.0).max(0.02),
        "junction step {junction_worst} vs median {median}"
    );
}

#[test]
fn rejects_impossible_periods() {
    let plan = loop_plan();

    assert!(render_loop(&plan, 0, 0, LoopExportOptions::default()).is_err());
    assert!(render_loop(
        &plan,
        0,
        nodaw_dsp::export::loop_render::MAX_PERIOD_FRAMES + 1,
        LoopExportOptions::default()
    )
    .is_err());
}

#[test]
fn long_reverb_tails_loop_without_a_seam() {
    let mut plan = loop_plan();

    plan.tracks[0].inserts = vec![InsertPlan {
        kind: "reverb".into(),
        params: serde_json::json!({
            "space": "cathedral",
            "room": 0.7,
            "mix": 0.4,
            "predelayFrames": 960,
            "lowCutHz": 180.0,
            "highCutHz": 12000.0
        }),
    }];

    let exported = render_loop(&plan, 0, PERIOD, LoopExportOptions::default()).expect("loop");

    println!(
        "[nodaw] cathedral loop: policy {:?}, periods {}, junction {:.4}, natural step {:.4}",
        exported.policy,
        exported.periods_rendered,
        exported.seam.junction_delta,
        exported.seam.natural_step
    );
    assert!(exported.samples.iter().all(|sample| sample.is_finite()));
    assert!(
        exported.seam.junction_delta < 0.05,
        "seam delta {}",
        exported.seam.junction_delta
    );
    assert!(
        (exported.seam.junction_delta - exported.seam.natural_step).abs() < 0.02,
        "junction {} differs from the natural step {}",
        exported.seam.junction_delta,
        exported.seam.natural_step
    );
}

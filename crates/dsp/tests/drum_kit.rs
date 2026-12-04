use nodaw_dsp::drums::{
    drum_plan, pad_for_note, ClapParams, DrumCircuit, DrumPad, DrumParams, KickParams, SnareParams,
};
use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::plan::*;
use nodaw_dsp::testing::render_block_plan;

fn kit_plan(params: DrumParams, events: Vec<PlanEvent>) -> RenderPlan {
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
            id: "drums".into(),
            instrument: drum_plan(params, 0.0),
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
        hash: "drum-test".into(),
    }
}

fn hit(frame: u64, id: u64, note: u8, velocity: u8) -> PlanEvent {
    PlanEvent {
        frame,
        kind: PlanEventKind::NoteOn {
            track: "drums".into(),
            id,
            pitch: note,
            velocity,
            articulation: None,
            glide: false,
        },
    }
}

fn render(plan: &RenderPlan, frames: usize) -> Vec<f32> {
    let mut engine = Engine::new(plan, OutputMode::Export).expect("plan");
    let mut output = vec![0.0f32; frames * 2];
    engine.process(&mut output);

    output
}

fn rms(samples: &[f32]) -> f32 {
    if samples.is_empty() {
        return 0.0;
    }

    (samples.iter().map(|sample| sample * sample).sum::<f32>() / samples.len() as f32).sqrt()
}

fn peak(samples: &[f32]) -> f32 {
    samples
        .iter()
        .fold(0.0f32, |peak, sample| peak.max(sample.abs()))
}

fn window(output: &[f32], from: usize, to: usize) -> Vec<f32> {
    output[from * 2..to * 2]
        .iter()
        .step_by(2)
        .copied()
        .collect()
}

#[test]
fn every_pad_produces_sound() {
    let mut synthetic = DrumParams::default();

    synthetic.kick.model = Some(DrumCircuit::Synthetic);
    synthetic.snare = SnareParams {
        model: Some(DrumCircuit::Synthetic),
        ..SnareParams::default()
    };

    for (params, (note, pad)) in [DrumParams::default(), synthetic]
        .into_iter()
        .flat_map(|params| {
            [
                (36u8, DrumPad::Kick),
                (38, DrumPad::Snare),
                (39, DrumPad::Clap),
                (42, DrumPad::HatClosed),
                (46, DrumPad::HatOpen),
                (45, DrumPad::Tom),
                (56, DrumPad::Perc),
            ]
            .map(|pad| (params, pad))
        })
    {
        assert_eq!(pad_for_note(note), pad, "note {note}");
        let output = render(&kit_plan(params, vec![hit(0, 1, note, 110)]), 24_000);

        assert!(peak(&output) > 0.002, "pad {pad:?} (note {note}) is silent");
        assert!(output.iter().all(|sample| sample.is_finite()));
    }
}

#[test]
fn closed_hat_chokes_the_open_hat() {
    let open_only = render(
        &kit_plan(DrumParams::default(), vec![hit(0, 1, 46, 110)]),
        24_000,
    );
    let choked = render(
        &kit_plan(
            DrumParams::default(),
            vec![hit(0, 1, 46, 110), hit(2_400, 2, 42, 110)],
        ),
        24_000,
    );
    let tail_open = rms(&window(&open_only, 7_200, 16_800));
    let tail_choked = rms(&window(&choked, 7_200, 16_800));

    assert!(tail_open > 1.0e-4, "open hat is silent");
    assert!(
        tail_choked < tail_open * 0.5,
        "closed hat did not choke the open hat: {tail_choked} vs {tail_open}"
    );
}

#[test]
fn velocity_scales_the_pad_level() {
    let loud = render(
        &kit_plan(DrumParams::default(), vec![hit(0, 1, 36, 127)]),
        12_000,
    );
    let quiet = render(
        &kit_plan(DrumParams::default(), vec![hit(0, 1, 36, 30)]),
        12_000,
    );

    assert!(peak(&loud) > peak(&quiet) * 2.0);
}

#[test]
fn kit_is_block_size_invariant() {
    let events = vec![
        hit(0, 1, 36, 120),
        hit(480, 2, 42, 90),
        hit(2_400, 3, 38, 100),
        hit(4_800, 4, 46, 80),
        hit(5_000, 5, 39, 110),
    ];
    let plan = kit_plan(DrumParams::default(), events);
    let frames = 24_000;
    let single = render_block_plan(&plan, frames, &[1]);
    let uniform = render_block_plan(&plan, frames, &[256]);
    let jittered = render_block_plan(&plan, frames, &[64, 1_000, 7, 333]);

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
fn factory_rejects_invalid_kit_params() {
    let params = DrumParams {
        kick: KickParams {
            tune_hz: 5.0,
            ..KickParams::default()
        },
        ..DrumParams::default()
    };
    let plan = kit_plan(params, vec![]);
    let Err(error) = Engine::new(&plan, OutputMode::Export) else {
        panic!("plan with kick tune 5 Hz must be rejected");
    };

    assert!(error.to_string().contains("kick.tuneHz"), "{error}");
}

#[test]
fn cymbals_ring_and_rides_ring_shorter() {
    for note in [49, 51, 52, 53, 55, 57, 59] {
        assert_eq!(pad_for_note(note), DrumPad::Cymbal, "note {note}");
    }

    let tail = |note: u8| {
        let plan = kit_plan(DrumParams::default(), vec![hit(0, 1, note, 110)]);
        let output = render(&plan, 96_000);

        rms(&window(&output, 48_000, 72_000))
    };
    let crash = tail(49);
    let ride = tail(51);
    let hat = tail(42);

    assert!(
        crash > 0.002,
        "a crash still rings after one second: {crash}"
    );
    assert!(
        ride < crash * 0.5,
        "a ride decays faster than a crash: {ride} vs {crash}"
    );
    assert!(hat < crash * 0.01, "a closed hat is long gone: {hat}");
}

#[test]
fn a_choked_open_hat_fades_out() {
    let mut params = DrumParams::default();

    params.hat_closed.level_db = -60.0;

    let choke = 9_600;
    let output = render(
        &kit_plan(
            params,
            vec![hit(0, 1, 46, 110), hit(choke as u64, 2, 42, 110)],
        ),
        24_000,
    );
    let before = rms(&window(&output, choke - 96, choke));
    let first = rms(&window(&output, choke + 16, choke + 64));
    let later = rms(&window(&output, choke + 480, choke + 960));

    assert!(before > 1.0e-3, "the open hat sounds: {before}");
    assert!(first > before * 0.2, "not cut dead: {first} vs {before}");
    assert!(
        later < before * 0.01,
        "gone after 10 ms: {later} vs {before}"
    );
}

#[test]
fn the_clap_follows_its_level() {
    let clap = |level_db: f32| {
        let params = DrumParams {
            clap: ClapParams {
                level_db,
                ..ClapParams::default()
            },
            ..DrumParams::default()
        };

        peak(&render(&kit_plan(params, vec![hit(0, 1, 39, 110)]), 12_000))
    };
    let ratio = clap(-12.0) / clap(-24.0);

    assert!((ratio - 3.98).abs() < 0.2, "12 dB apart: {ratio}");
}

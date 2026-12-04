use nodaw_dsp::engine::{Engine, EngineError, OutputMode, Reclaimed};
use nodaw_dsp::instruments::{
    test_instrument_plan, EnvelopeParams, FilterKind, FilterParams, TEST_SINE,
};
use nodaw_dsp::plan::*;
use nodaw_dsp::testing::{checksum, fixture_plan};

const FRAMES: usize = 60_000;

fn render(engine: &mut Engine, frames: usize) -> Vec<f32> {
    let mut output = vec![0.0f32; frames * 2];
    engine.process(&mut output);

    output
}

fn silent_plan() -> RenderPlan {
    let mut plan = fixture_plan();
    plan.tracks.truncate(1);
    plan.tracks[0].id = "sine".into();
    plan.tracks[0].instrument = test_instrument_plan(
        TEST_SINE,
        -10.0,
        EnvelopeParams {
            attack_s: 0.01,
            decay_s: 0.1,
            sustain: 0.8,
            release_s: 0.05,
        },
        FilterParams {
            kind: FilterKind::None,
            cutoff_hz: 10_000.0,
            resonance: 0.7,
        },
    );
    plan.tracks[0].sends = Vec::new();
    plan.tracks[0].inserts = Vec::new();
    plan.automation = Vec::new();
    plan.events = Vec::new();

    plan
}

fn note_on(track: &str, frame: u64, pitch: u8) -> PlanEvent {
    PlanEvent {
        frame,
        kind: PlanEventKind::NoteOn {
            id: 0,
            track: track.into(),
            pitch,
            velocity: 100,
            articulation: None,
            glide: false,
        },
    }
}

#[test]
fn gain_diffs_ramp_without_clicks() {
    let mut plan = silent_plan();
    plan.events = vec![
        note_on("sine", 0, 60),
        PlanEvent {
            frame: FRAMES as u64,
            kind: PlanEventKind::NoteOff {
                id: 0,
                track: "sine".into(),
                pitch: 60,
            },
        },
    ];

    let mut reference = Engine::new(&plan, OutputMode::Export).expect("plan");
    let mut changed = Engine::new(&plan, OutputMode::Export).expect("plan");
    let mut reference_stream = Vec::new();
    let mut changed_stream = Vec::new();

    for block in 0..4 {
        if block == 2 {
            let reclaimed = changed
                .apply_diff(&PlanDiff::SetTrackParams {
                    id: "sine".into(),
                    gain_db: Some(-60.0),
                    pan: None,
                    mute: None,
                    solo: None,
                })
                .expect("in-place diff");

            assert!(matches!(reclaimed, Reclaimed::Nothing));
        }

        reference_stream.extend(render(&mut reference, FRAMES / 4));
        changed_stream.extend(render(&mut changed, FRAMES / 4));
    }

    let max_step = |stream: &[f32]| {
        let mut max = 0.0f32;

        for index in 1..stream.len() {
            max = max.max((stream[index] - stream[index - 1]).abs());
        }

        max
    };

    assert!(
        max_step(&changed_stream) <= max_step(&reference_stream) + 0.01,
        "gain diff clicked: {} vs reference {}",
        max_step(&changed_stream),
        max_step(&reference_stream)
    );
    assert!(
        checksum(&reference_stream) != checksum(&changed_stream),
        "the diff must change the stream"
    );
}

#[test]
fn diffs_apply_deterministically() {
    let plan = fixture_plan();
    let mut first = Engine::new(&plan, OutputMode::Export).expect("plan");
    let mut second = Engine::new(&plan, OutputMode::Export).expect("plan");
    let mut first_stream = render(&mut first, FRAMES);
    let mut second_stream = render(&mut second, FRAMES);

    assert_eq!(checksum(&first_stream), checksum(&second_stream));

    let events = vec![note_on("lead", FRAMES as u64, 76)];
    first
        .apply_diff(&PlanDiff::SetEvents {
            events: events.clone(),
        })
        .expect("events diff");
    second
        .apply_diff(&PlanDiff::SetEvents { events })
        .expect("events diff");
    first_stream.extend(render(&mut first, 48_000));
    second_stream.extend(render(&mut second, 48_000));

    assert_eq!(
        checksum(&first_stream[FRAMES * 2..]),
        checksum(&second_stream[FRAMES * 2..])
    );
}

#[test]
fn event_diffs_drop_past_events_and_replace_pending_ones() {
    let plan = silent_plan();
    let mut engine = Engine::new(&plan, OutputMode::Export).expect("plan");
    let _ = render(&mut engine, 4_096);
    let reclaimed = engine
        .apply_diff(&PlanDiff::SetEvents {
            events: vec![note_on("sine", 0, 60)],
        })
        .expect("events diff");

    match reclaimed {
        Reclaimed::Events(previous) => assert!(previous.is_empty()),
        _ => panic!("expected reclaimed events"),
    }

    let past = render(&mut engine, 4_096);
    let peak = past
        .iter()
        .fold(0.0f32, |peak, sample| peak.max(sample.abs()));

    assert!(peak < 1.0e-6, "a past event was retriggered: peak {peak}");

    let frame = engine.frame();
    engine
        .apply_diff(&PlanDiff::SetEvents {
            events: vec![note_on("sine", frame, 60)],
        })
        .expect("events diff");
    let future = render(&mut engine, 4_096);
    let peak = future
        .iter()
        .fold(0.0f32, |peak, sample| peak.max(sample.abs()));

    assert!(peak > 0.01, "future event did not play: peak {peak}");
}

#[test]
fn structural_replace_goes_through_prepare_and_swap() {
    use nodaw_dsp::engine::CROSSFADE_FRAMES;

    let plan = fixture_plan();
    let mut engine = Engine::new(&plan, OutputMode::Export).expect("plan");
    let _ = render(&mut engine, 48_000);
    let error = match engine.apply_diff(&PlanDiff::ReplacePlan {
        plan: Box::new(plan.clone()),
    }) {
        Ok(_) => panic!("structural diffs must not apply in place"),
        Err(error) => error,
    };

    assert!(matches!(error, EngineError::StructuralDiff));

    let prepared = Engine::prepare(&plan, OutputMode::Export).expect("prepare");
    let reclaimed = engine.swap(prepared, 48_000);

    assert!(matches!(reclaimed, Reclaimed::Nothing));

    let swapped = render(&mut engine, 24_000);
    let retired = engine.take_retired();

    assert!(matches!(retired, Some(Reclaimed::Plan(_))));

    let mut fresh = Engine::new(&plan, OutputMode::Export).expect("plan");
    fresh.seek(48_000);
    let fresh_tail = render(&mut fresh, 24_000);
    let fade = CROSSFADE_FRAMES as usize * 2;

    let mut sum = 0.0f64;
    let mut reference = 0.0f64;

    for index in fade..swapped.len() {
        let delta = (swapped[index] - fresh_tail[index]) as f64;
        let value = fresh_tail[index] as f64;

        sum += delta * delta;
        reference += value * value;
    }

    let rms = (sum / (swapped.len() - fade) as f64).sqrt();
    let fresh_rms = (reference / (swapped.len() - fade) as f64).sqrt();

    assert!(
        rms < (fresh_rms * 2.0e-3).max(1.0e-5),
        "post-crossfade RMS difference {rms} against material {fresh_rms}"
    );
}

#[test]
fn swaps_crossfade_without_clicks() {
    use nodaw_dsp::engine::CROSSFADE_FRAMES;

    let plan = fixture_plan();
    let mut engine = Engine::new(&plan, OutputMode::Export).expect("plan");
    let mut reference = Engine::new(&plan, OutputMode::Export).expect("plan");
    let _ = render(&mut engine, 24_000);
    let _ = render(&mut reference, 24_000);

    let prepared = Engine::prepare(&plan, OutputMode::Export).expect("prepare");
    let _ = engine.swap(prepared, 24_000);
    let swapped = render(&mut engine, CROSSFADE_FRAMES as usize * 4);
    let reference_stream = render(&mut reference, CROSSFADE_FRAMES as usize * 4);
    let max_step = |stream: &[f32]| {
        let mut max = 0.0f32;

        for index in 1..stream.len() {
            max = max.max((stream[index] - stream[index - 1]).abs());
        }

        max
    };

    assert!(
        max_step(&swapped) <= max_step(&reference_stream) + 0.05,
        "swap clicked: {} vs reference {}",
        max_step(&swapped),
        max_step(&reference_stream)
    );
}

#[test]
fn identical_event_diffs_at_arbitrary_splits_are_noops() {
    let plan = fixture_plan();
    let mut reference = Engine::new(&plan, OutputMode::Export).expect("plan");
    let mut diffed = Engine::new(&plan, OutputMode::Export).expect("plan");
    let splits = [
        3u64, 49_999, 50_000, 50_001, 72_001, 120_000, 179_999, 180_000,
    ];
    let mut split = 0usize;
    let mut position = 0u64;
    let frames = 200_000usize;
    let mut reference_stream = Vec::with_capacity(frames * 2);
    let mut diffed_stream = Vec::with_capacity(frames * 2);

    while position < frames as u64 {
        while split < splits.len() && splits[split] <= position {
            diffed
                .apply_diff(&PlanDiff::SetEvents {
                    events: plan.events.clone(),
                })
                .expect("identical diff");
            split += 1;
        }

        let block = 256usize.min(frames - position as usize);
        let mut reference_block = vec![0.0f32; block * 2];
        let mut diffed_block = vec![0.0f32; block * 2];
        reference.process(&mut reference_block);
        diffed.process(&mut diffed_block);
        reference_stream.extend_from_slice(&reference_block);
        diffed_stream.extend_from_slice(&diffed_block);
        position += block as u64;
    }

    assert_eq!(checksum(&reference_stream), checksum(&diffed_stream));
}

#[test]
fn a_diff_prepared_before_apply_drops_only_past_events() {
    let plan = fixture_plan();
    let mut reference = Engine::new(&plan, OutputMode::Export).expect("plan");
    let mut diffed = Engine::new(&plan, OutputMode::Export).expect("plan");
    let _ = render(&mut reference, 70_000);
    let _ = render(&mut diffed, 50_000);
    let prepared = diffed
        .prepare_diff(&PlanDiff::SetEvents {
            events: plan.events.clone(),
        })
        .expect("prepare");
    let _ = render(&mut diffed, 20_000);
    let _ = diffed.apply_prepared(prepared);
    let reference_stream = render(&mut reference, 24_000);
    let diffed_stream = render(&mut diffed, 24_000);

    assert_eq!(checksum(&reference_stream), checksum(&diffed_stream));
}

#[test]
fn swaps_keep_the_playing_inserts_state() {
    use nodaw_dsp::engine::chase_events;

    let mut plan = silent_plan();
    plan.events = vec![note_on("sine", 0, 48)];
    plan.tracks[0].inserts = vec![InsertPlan {
        kind: "compressor".into(),
        params: serde_json::json!({ "thresholdDb": -36.0, "ratio": 8.0, "attackMs": 40.0, "releaseMs": 200.0, "kneeDb": 0.0, "makeupDb": 0.0, "mix": 1.0 }),
    }];

    let mut engine = Engine::new(&plan, OutputMode::Export).expect("plan");
    let mut reference = Engine::new(&plan, OutputMode::Export).expect("plan");
    let _ = render(&mut engine, 24_000);
    let _ = render(&mut reference, 24_000);

    let prepared = Engine::prepare(&plan, OutputMode::Export).expect("prepare");
    let _ = engine.swap(prepared, 24_000);
    engine.chase(&chase_events(&plan, 24_000));

    let swapped = render(&mut engine, 4_800);
    let steady = render(&mut reference, 4_800);
    let rms = |stream: &[f32]| {
        (stream[960..]
            .iter()
            .map(|sample| sample * sample)
            .sum::<f32>()
            / (stream.len() - 960) as f32)
            .sqrt()
    };
    let difference_db = 20.0 * (rms(&swapped) / rms(&steady)).log10();

    assert!(
        difference_db.abs() < 1.0,
        "the swap changed the level by {difference_db:.1} dB"
    );
}

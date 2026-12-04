use nodaw_dsp::engine::{
    chase_events, plan_track_index, Engine, OutputMode, PreparedDiff, PreviewNote,
};
use nodaw_dsp::instruments::{
    test_instrument_plan, EnvelopeParams, FilterKind, FilterParams, TEST_SINE,
};
use nodaw_dsp::plan::*;
use nodaw_dsp::testing::checksum;

fn tone_plan(events: Vec<PlanEvent>, duration_frames: u64) -> RenderPlan {
    RenderPlan {
        version: PLAN_VERSION,
        engine: "test".into(),
        gen: 1,
        sample_rate: INTERNAL_SAMPLE_RATE,
        duration_frames,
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
                    attack_s: 0.001,
                    decay_s: 0.01,
                    sustain: 1.0,
                    release_s: 0.01,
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
        events,
        automation: Vec::new(),
        dependencies: Vec::new(),
        hash: "test-plan".into(),
    }
}

fn note_on(frame: u64, id: u64, velocity: u8) -> PlanEvent {
    PlanEvent {
        frame,
        kind: PlanEventKind::NoteOn {
            track: "sine".into(),
            id,
            pitch: 69,
            velocity,
            articulation: None,
            glide: false,
        },
    }
}

fn note_off(frame: u64, id: u64) -> PlanEvent {
    PlanEvent {
        frame,
        kind: PlanEventKind::NoteOff {
            track: "sine".into(),
            id,
            pitch: 69,
        },
    }
}

fn render(engine: &mut Engine, frames: usize) -> Vec<f32> {
    let mut output = vec![0.0f32; frames * 2];
    engine.process(&mut output);

    output
}

fn peak(samples: &[f32]) -> f32 {
    samples
        .iter()
        .fold(0.0f32, |peak, sample| peak.max(sample.abs()))
}

#[test]
fn note_off_releases_the_matching_id_not_the_latest_same_pitch() {
    let quiet_tail = |first_velocity: u8, second_velocity: u8| {
        let plan = tone_plan(
            vec![
                note_on(0, 1, first_velocity),
                note_on(24_000, 2, second_velocity),
                note_off(48_000, 1),
                note_off(96_000, 2),
            ],
            96_000,
        );
        let mut engine = Engine::new(&plan, OutputMode::Export).expect("plan");
        let _ = render(&mut engine, 48_000);
        let tail = render(&mut engine, 48_000);

        peak(&tail)
    };

    let quiet_second = quiet_tail(127, 20);
    let loud_second = quiet_tail(20, 127);

    assert!(
        quiet_second < loud_second,
        "id pairing lost: first {quiet_second}, second {loud_second}"
    );
}

#[test]
fn frame_range_patches_compose_in_order_and_match_a_direct_plan() {
    let base = tone_plan(vec![note_on(0, 1, 80), note_off(96_000, 1)], 96_000);
    let first_window = vec![note_on(0, 2, 100)];
    let second_window = vec![
        note_off(48_000, 2),
        note_on(48_000, 3, 60),
        note_off(96_000, 3),
    ];
    let both = tone_plan(
        vec![
            note_on(0, 2, 100),
            note_off(48_000, 2),
            note_on(48_000, 3, 60),
            note_off(96_000, 3),
        ],
        96_000,
    );

    let mut patched = Engine::new(&base, OutputMode::Export).expect("plan");

    patched.apply_prepared(
        PreparedDiff::events_range(&plan_track_index(&base), 0, 48_000, &first_window)
            .expect("first patch"),
    );
    patched.apply_prepared(
        PreparedDiff::events_range(&plan_track_index(&base), 48_000, 96_000, &second_window)
            .expect("second patch"),
    );

    let mut direct = Engine::new(&both, OutputMode::Export).expect("plan");

    assert_eq!(
        checksum(&render(&mut patched, 96_000)),
        checksum(&render(&mut direct, 96_000))
    );
}

#[test]
fn chase_replays_notes_held_at_the_seek_point() {
    let plan = tone_plan(vec![note_on(0, 1, 100), note_off(96_000, 1)], 96_000);
    let chased = chase_events(&plan, 48_000);

    assert_eq!(chased.len(), 1);

    let mut silent = Engine::new(&plan, OutputMode::Export).expect("plan");
    silent.seek(48_000);
    let after_plain_seek = render(&mut silent, 24_000);

    let mut chased_engine = Engine::new(&plan, OutputMode::Export).expect("plan");
    chased_engine.seek(48_000);
    chased_engine.chase(&chased);
    let after_chase = render(&mut chased_engine, 24_000);

    assert!(peak(&after_plain_seek) < 1.0e-6, "plain seek still sounded");
    assert!(
        peak(&after_chase) > 0.05,
        "chase did not replay the held note"
    );
}

#[test]
fn a_preview_note_sounds_while_the_timeline_stands_and_releases_on_its_note_off() {
    let plan = tone_plan(vec![note_on(48_000, 1, 100), note_off(96_000, 1)], 96_000);
    let mut engine = Engine::new(&plan, OutputMode::Export).expect("plan");
    let mut block = vec![0.0_f32; 12_000 * 2];
    let note = PreviewNote {
        track: 0,
        id: u64::MAX,
        pitch: 60,
        velocity: 100,
        on: true,
    };

    engine.process_held(&mut block);
    assert!(peak(&block) < 1.0e-6, "nothing plays before the preview");

    engine.preview_note(note);
    engine.process_held(&mut block);
    assert!(peak(&block) > 0.05, "the preview note did not sound");

    engine.preview_note(PreviewNote { on: false, ..note });
    engine.process_held(&mut block);
    engine.process_held(&mut block);
    assert!(peak(&block) < 1.0e-6, "the preview note did not release");
    assert_eq!(engine.frame(), 0, "a held render moved the timeline");

    engine.preview_note(PreviewNote { track: 9, ..note });
}

#[test]
fn meters_report_interval_peak_and_rms_and_reset() {
    let plan = tone_plan(vec![note_on(0, 1, 100), note_off(24_000, 1)], 96_000);
    let mut engine = Engine::new(&plan, OutputMode::Export).expect("plan");

    let _ = render(&mut engine, 12_000);
    let loud_peak = engine.meters()[0];
    let loud_frames = engine.meter_frames();
    let loud_energy = engine.meter_energy()[0];

    assert!(loud_peak > 0.0);
    assert_eq!(loud_frames, 12_000);
    assert!(loud_energy > 0.0);

    let loud_rms = (loud_energy / loud_frames as f32).sqrt();

    assert!(loud_rms > 0.0 && loud_rms <= loud_peak);

    let _ = render(&mut engine, 12_000);
    engine.reset_meters();
    let _ = render(&mut engine, 12_000);
    let quiet_peak = engine.meters()[0];

    assert!(
        quiet_peak < loud_peak,
        "quiet interval did not lower the meter"
    );

    engine.reset_meters();
    let _ = render(&mut engine, 4_800);

    assert_eq!(engine.meters()[0], 0.0, "meters did not reset");
    assert_eq!(engine.meter_frames(), 4_800);
}

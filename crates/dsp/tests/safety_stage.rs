use nodaw_dsp::diagnostics::{DiagnosticKind, Diagnostics};
use nodaw_dsp::effects::test_delay_plan;
use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::instruments::{
    test_instrument_plan, EnvelopeParams, FilterKind, FilterParams, TEST_SINE,
};
use nodaw_dsp::plan::*;
use nodaw_dsp::safety::{SafetyStage, SAFETY_CEILING, SAFETY_CEILING_DB};

#[test]
fn non_finite_input_is_scrubbed_and_reported() {
    let mut stage = SafetyStage::new();
    let mut diagnostics = Diagnostics::new();
    let (left, right) = stage.process(f32::NAN, 1.0, &mut diagnostics, 10, Some(2));

    assert_eq!((left, right), (0.0, 0.0));
    assert_eq!(diagnostics.entries().len(), 1);
    assert_eq!(diagnostics.entries()[0].kind, DiagnosticKind::NonFinite);
    assert_eq!(diagnostics.entries()[0].track, Some(2));

    let _ = stage.process(0.5, 0.0, &mut diagnostics, 11, None);
    let (left, _) = stage.process(f32::INFINITY, 0.0, &mut diagnostics, 12, None);
    assert_eq!(left, 0.0);
    assert_eq!(diagnostics.entries().len(), 2);
}

#[test]
fn runaway_gain_is_limited_at_the_ceiling_and_dc_is_blocked() {
    let mut stage = SafetyStage::new();
    let mut diagnostics = Diagnostics::new();
    let mut peak = 0.0f32;
    let mut last = 0.0f32;

    for frame in 0..96_000 {
        let (left, _) = stage.process(1_000.0, 1_000.0, &mut diagnostics, frame, None);
        peak = peak.max(left.abs());
        last = left;
    }

    assert!(peak <= SAFETY_CEILING + 1.0e-6, "ceiling breached: {peak}");
    assert!(last.abs() < 0.05, "DC not blocked: {last}");
    assert!(diagnostics
        .entries()
        .iter()
        .any(|entry| entry.kind == DiagnosticKind::CeilingEngaged));
}

#[test]
fn true_peak_backstop_catches_inter_sample_overshoot() {
    use nodaw_dsp::analysis::loudness;

    let amplitude = 1.2f32;
    let frames = 48_000usize;
    let mut stage = SafetyStage::new();
    let mut diagnostics = Diagnostics::new();
    let mut raw = Vec::with_capacity(frames * 2);
    let mut processed = Vec::with_capacity(frames * 2);

    for index in 0..frames {
        let value = libm::sinf(
            core::f32::consts::TAU * 12_000.0 * index as f32 / 48_000.0
                + core::f32::consts::FRAC_PI_4,
        ) * amplitude;

        raw.push(value);
        raw.push(value);

        let (left, right) = stage.process(value, value, &mut diagnostics, index as u64, None);

        processed.push(left);
        processed.push(right);
    }

    let input = loudness::measure(&raw, 48_000.0);
    let tail = loudness::measure(&processed[24_000..], 48_000.0);
    let tail_db = loudness::linear_to_db(tail.true_peak).unwrap_or(f32::NAN);

    assert!(
        input.sample_peak <= SAFETY_CEILING && input.true_peak > SAFETY_CEILING,
        "fixture must overshoot only in the true peak (sample {}, true {})",
        input.sample_peak,
        input.true_peak
    );
    assert!(
        tail_db <= SAFETY_CEILING_DB + 0.2
            && tail_db < loudness::linear_to_db(input.true_peak).unwrap_or(f32::NAN) - 0.5,
        "backstop left {tail_db:.2} dBTP"
    );
    assert!(tail.sample_peak <= SAFETY_CEILING + 1.0e-6);
    assert!(diagnostics
        .entries()
        .iter()
        .any(|entry| entry.kind == DiagnosticKind::CeilingEngaged));
}

#[test]
fn safety_stage_is_transparent_below_the_backstop() {
    let mut stage = SafetyStage::new();
    let mut diagnostics = Diagnostics::new();

    for index in 0..48_000u64 {
        let value = libm::sinf(core::f32::consts::TAU * 1_000.0 * index as f32 / 48_000.0) * 0.5;
        let (left, right) = stage.process(value, value, &mut diagnostics, index, None);

        assert_eq!((left, right), (value, value));
    }

    assert!(diagnostics.entries().is_empty());
}

#[test]
fn pathological_plan_stays_below_the_ceiling() {
    let mut plan = RenderPlan {
        version: PLAN_VERSION,
        engine: "test".into(),
        gen: 1,
        sample_rate: INTERNAL_SAMPLE_RATE,
        duration_frames: 48_000 * 4,
        tempo_map: TempoMap {
            bpm: 120.0,
            changes: Vec::new(),
            meters: None,
        },
        tracks: vec![TrackPlan {
            id: "hot".into(),
            instrument: test_instrument_plan(
                TEST_SINE,
                24.0,
                EnvelopeParams {
                    attack_s: 0.0,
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
            gain_db: 24.0,
            pan: 0.0,
            mute: false,
            solo: false,
            bus: "hot".into(),
            sends: Vec::new(),
            inserts: vec![test_delay_plan(240, 1.0, 0.95)],
        }],
        buses: vec![BusPlan {
            id: "hot".into(),
            gain_db: 24.0,
            pan: 0.0,
            mute: false,
            output: "master".into(),
            inserts: Vec::new(),
        }],
        master: MasterPlan {
            gain_db: 24.0,
            inserts: Vec::new(),
        },
        events: Vec::new(),
        automation: Vec::new(),
        dependencies: Vec::new(),
        hash: "test-plan".into(),
    };

    for step in 0..8u64 {
        plan.events.push(PlanEvent {
            frame: step * 12_000,
            kind: PlanEventKind::NoteOn {
                id: 0,
                track: "hot".into(),
                pitch: 69,
                velocity: 127,
                articulation: None,
                glide: false,
            },
        });
        plan.events.push(PlanEvent {
            frame: step * 12_000 + 6_000,
            kind: PlanEventKind::NoteOff {
                id: 0,
                track: "hot".into(),
                pitch: 69,
            },
        });
    }

    let mut engine = Engine::new(&plan, OutputMode::Export).expect("plan");
    let mut buffer = vec![0.0f32; 512 * 2];
    let mut peak = 0.0f32;

    for _ in 0..(48_000 * 4 / 512) {
        engine.process(&mut buffer);

        for sample in &buffer {
            assert!(sample.is_finite(), "non-finite output escaped");

            peak = peak.max(sample.abs());
        }
    }

    assert!(peak <= SAFETY_CEILING + 1.0e-6, "ceiling breached: {peak}");
    assert!(engine.diagnostics().entries().iter().any(|entry| {
        entry.kind == DiagnosticKind::CeilingEngaged || entry.kind == DiagnosticKind::NonFinite
    }));
}

#[test]
fn preview_mode_ramps_in_and_caps_loudness() {
    let mut plan = RenderPlan {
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
            id: "sine".into(),
            instrument: test_instrument_plan(
                TEST_SINE,
                0.0,
                EnvelopeParams {
                    attack_s: 0.0,
                    decay_s: 0.0,
                    sustain: 1.0,
                    release_s: 0.0,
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
        events: vec![PlanEvent {
            frame: 0,
            kind: PlanEventKind::NoteOn {
                id: 0,
                track: "sine".into(),
                pitch: 69,
                velocity: 127,
                articulation: None,
                glide: false,
            },
        }],
        automation: Vec::new(),
        dependencies: Vec::new(),
        hash: "test-plan".into(),
    };
    let _ = &mut plan;
    let mut engine = Engine::new(&plan, OutputMode::Preview { cap_db: -12.0 }).expect("plan");
    let mut buffer = vec![0.0f32; 48_000 * 2];
    engine.process(&mut buffer);
    let first = buffer[0].abs();
    let peak = buffer
        .iter()
        .fold(0.0f32, |peak, sample| peak.max(sample.abs()));

    assert!(first < 0.01, "preview must ramp in from silence");
    assert!(peak > 0.05, "preview must be audible");
    assert!(peak <= 0.31, "preview cap exceeded: {peak}");
}

#[test]
fn export_stays_below_the_ceiling() {
    let plan = nodaw_dsp::testing::fixture_plan();
    let mut export = Engine::new(&plan, OutputMode::Export).expect("plan");
    let mut buffer = vec![0.0f32; 24_000 * 2];
    export.process(&mut buffer);
    let peak = buffer
        .iter()
        .fold(0.0f32, |peak, sample| peak.max(sample.abs()));

    assert!(peak > 0.0);
    assert!(peak <= SAFETY_CEILING + 1.0e-6);
}

#![cfg(feature = "native-fx")]

use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::plan::*;
use nodaw_dsp::rings::{rings_plan, RingsExciter, RingsModel, RingsParams};
use nodaw_dsp::testing::{checksum, render_block_plan};

const RATE: u32 = 48_000;

fn note_on(frame: u64, id: u64, pitch: u8, velocity: u8) -> PlanEvent {
    PlanEvent {
        frame,
        kind: PlanEventKind::NoteOn {
            track: "voice".into(),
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
            track: "voice".into(),
            id,
            pitch,
        },
    }
}

fn plan(params: RingsParams, events: Vec<PlanEvent>) -> RenderPlan {
    RenderPlan {
        version: PLAN_VERSION,
        engine: "test".into(),
        gen: 1,
        sample_rate: RATE,
        duration_frames: RATE as u64 * 4,
        tempo_map: TempoMap {
            bpm: 120.0,
            changes: Vec::new(),
            meters: None,
        },
        tracks: vec![TrackPlan {
            id: "voice".into(),
            instrument: rings_plan(params, 0.0),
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
        hash: "rings".into(),
    }
}

fn render(plan: &RenderPlan, frames: usize) -> Vec<f32> {
    let mut engine = Engine::new(plan, OutputMode::Export).expect("engine");
    let mut out = vec![0.0f32; frames * 2];

    engine.process(&mut out);

    out
}

fn mono(samples: &[f32], range: core::ops::Range<usize>) -> Vec<f32> {
    samples
        .chunks(2)
        .skip(range.start)
        .take(range.len())
        .map(|frame| frame[0] + frame[1])
        .collect()
}

fn goertzel(channel: &[f32], frequency: f64) -> f64 {
    let omega = std::f64::consts::TAU * frequency / f64::from(RATE);
    let coefficient = 2.0 * omega.cos();
    let (mut s1, mut s2) = (0.0f64, 0.0f64);

    for sample in channel {
        let s0 = f64::from(*sample) + coefficient * s1 - s2;

        s2 = s1;
        s1 = s0;
    }

    (s1 * s1 + s2 * s2 - coefficient * s1 * s2).sqrt() / channel.len() as f64
}

fn cents_error(channel: &[f32], expected: f64) -> f64 {
    (-200..=200)
        .map(|step| f64::from(step) * 0.5)
        .map(|cents| {
            (
                cents,
                goertzel(channel, expected * 2f64.powf(cents / 1200.0)),
            )
        })
        .fold((0.0, f64::MIN), |best, candidate| {
            if candidate.1 > best.1 {
                candidate
            } else {
                best
            }
        })
        .0
}

fn rms(channel: &[f32]) -> f64 {
    (channel
        .iter()
        .map(|sample| f64::from(*sample).powi(2))
        .sum::<f64>()
        / channel.len().max(1) as f64)
        .sqrt()
}

fn tuned(model: RingsModel) -> RingsParams {
    let string = matches!(model, RingsModel::String | RingsModel::Sympathetic);

    RingsParams {
        model,
        structure: if model == RingsModel::Fm { 0.235 } else { 0.0 },
        brightness: if string { 0.8 } else { 0.5 },
        damping: 0.8,
        position: if model == RingsModel::Fm { 0.5 } else { 0.3 },
        ..RingsParams::default()
    }
}

#[test]
fn every_model_sounds_at_the_note_from_a2_to_a7() {
    let mut report = Vec::new();

    for model in [
        RingsModel::Modal,
        RingsModel::Sympathetic,
        RingsModel::String,
        RingsModel::Fm,
    ] {
        for (pitch, hertz) in [
            (45u8, 110.0),
            (57, 220.0),
            (69, 440.0),
            (81, 880.0),
            (93, 1_760.0),
            (105, 3_520.0),
        ] {
            let samples = render(
                &plan(tuned(model), vec![note_on(0, 1, pitch, 100)]),
                RATE as usize,
            );
            let error = cents_error(&mono(&samples, 2_400..24_000), hertz);

            report.push((model, pitch, error));
        }
    }

    let off: Vec<String> = report
        .iter()
        .filter(|(_, _, error)| error.abs() > 15.0)
        .map(|(model, pitch, error)| format!("{model:?} note {pitch}: {error:+.1} cents"))
        .collect();

    assert!(off.is_empty(), "off pitch:\n{}", off.join("\n"));
}

#[test]
fn a_released_note_is_damped_and_a_held_one_rings_on() {
    let params = RingsParams {
        damping: 0.85,
        release_damping: 0.2,
        ..tuned(RingsModel::Modal)
    };
    let held = render(
        &plan(params, vec![note_on(0, 1, 57, 100)]),
        RATE as usize * 2,
    );
    let released = render(
        &plan(
            params,
            vec![note_on(0, 1, 57, 100), note_off(12_000, 1, 57)],
        ),
        RATE as usize * 2,
    );
    let tail = 48_000..72_000;

    assert!(
        rms(&mono(&held, tail.clone())) > rms(&mono(&released, tail)) * 4.0,
        "note-off must damp the resonator"
    );
}

#[test]
fn velocity_and_both_exciters_strike_the_resonator() {
    for exciter in [RingsExciter::Strike, RingsExciter::Noise] {
        for model in [RingsModel::Modal, RingsModel::String] {
            let params = RingsParams {
                exciter,
                ..tuned(model)
            };
            let soft = render(&plan(params, vec![note_on(0, 1, 60, 30)]), 24_000);
            let hard = render(&plan(params, vec![note_on(0, 1, 60, 127)]), 24_000);

            assert!(
                rms(&mono(&hard, 0..24_000)) > 1.0e-3,
                "{exciter:?} {model:?} is silent"
            );
            assert!(
                rms(&mono(&hard, 0..24_000)) > rms(&mono(&soft, 0..24_000)),
                "{exciter:?} {model:?}: velocity must matter"
            );
        }
    }
}

#[test]
fn rendering_is_block_size_invariant_and_the_same_on_any_thread() {
    let events = vec![
        note_on(0, 1, 48, 100),
        note_on(3_000, 2, 55, 80),
        note_off(20_000, 1, 48),
        note_on(25_000, 3, 62, 90),
    ];
    let plan = plan(tuned(RingsModel::String), events);
    let whole = checksum(&render_block_plan(&plan, 40_000, &[40_000]));

    for blocks in [&[1usize, 7, 128][..], &[23, 25], &[512]] {
        assert_eq!(
            checksum(&render_block_plan(&plan, 40_000, blocks)),
            whole,
            "blocks {blocks:?}"
        );
    }

    let threads: Vec<u64> = std::thread::scope(|scope| {
        let handles: Vec<_> = (0..4)
            .map(|_| scope.spawn(|| checksum(&render_block_plan(&plan, 40_000, &[512]))))
            .collect();

        handles
            .into_iter()
            .map(|handle| handle.join().expect("thread"))
            .collect()
    });

    assert!(
        threads.iter().all(|sum| *sum == whole),
        "the noise stream must not depend on the thread"
    );
}

#[test]
fn processing_and_reset_do_not_allocate_and_reset_restarts_cleanly() {
    let plan = plan(
        tuned(RingsModel::Sympathetic),
        vec![note_on(0, 1, 52, 100), note_on(1_000, 2, 59, 100)],
    );
    let mut engine = Engine::new(&plan, OutputMode::Export).expect("engine");
    let mut first = vec![0.0f32; 4_800 * 2];
    let mut again = vec![0.0f32; 4_800 * 2];
    // SAFETY: plain counter reads.
    let before = unsafe { fx_sys::nodaw_fx_guarded_allocations() };

    engine.process(&mut first);
    engine.seek(0);
    engine.process(&mut again);

    assert_eq!(
        unsafe { fx_sys::nodaw_fx_guarded_allocations() },
        before,
        "the part allocated while processing or resetting"
    );
    assert_eq!(
        checksum(&first),
        checksum(&again),
        "a reset must restart the parts exactly"
    );
}

#[test]
fn a_full_pool_renders_far_faster_than_realtime() {
    let params = RingsParams {
        voices: 4,
        ..tuned(RingsModel::Sympathetic)
    };
    let events = (0..4u8)
        .map(|index| {
            note_on(
                u64::from(index) * 100,
                u64::from(index) + 1,
                48 + index * 5,
                100,
            )
        })
        .collect();
    let plan = plan(params, events);
    let mut engine = Engine::new(&plan, OutputMode::Export).expect("engine");
    let mut block = vec![0.0f32; 128 * 2];
    let mut times = Vec::with_capacity(750);

    for _ in 0..750 {
        let start = std::time::Instant::now();

        engine.process(&mut block);
        times.push(start.elapsed());
    }

    times.sort();

    let p99 = times[times.len() * 99 / 100];

    assert!(
        p99 < std::time::Duration::from_micros(2_667),
        "99th-percentile block took {p99:?}"
    );
}

#[test]
fn the_factory_rejects_out_of_range_params() {
    use nodaw_dsp::factories::DefaultInstrumentFactory;
    use nodaw_dsp::traits::InstrumentFactory;

    let factory = DefaultInstrumentFactory::default();

    for params in [
        RingsParams {
            voices: 5,
            ..RingsParams::default()
        },
        RingsParams {
            damping: 1.5,
            ..RingsParams::default()
        },
        RingsParams {
            structure: f32::NAN,
            ..RingsParams::default()
        },
    ] {
        assert!(factory
            .create(&rings_plan(params, 0.0), RATE as f32)
            .is_err());
    }
}

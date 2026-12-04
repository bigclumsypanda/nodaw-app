#![cfg(feature = "plaits")]

use nodaw_dsp::dx::{dx_plan, DxEnvelopeParams, DxOperatorParams, DxParams};
use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::factories::DefaultInstrumentFactory;
use nodaw_dsp::plan::*;
use nodaw_dsp::testing::{checksum, render_block_plan};
use nodaw_dsp::traits::InstrumentFactory;

// `assert_no_alloc` checks debug builds only; its release build is a no-op.
#[cfg(debug_assertions)]
#[global_allocator]
static ALLOCATOR: assert_no_alloc::AllocDisabler = assert_no_alloc::AllocDisabler;

const RATE: u32 = 48_000;

fn sine_patch() -> DxParams {
    let mut params = DxParams::default();

    params.operators[0].envelope = DxEnvelopeParams {
        rates: [99, 99, 99, 60],
        levels: [99, 99, 99, 0],
    };

    params
}

fn modulated_patch(modulator_level: u8, velocity_sensitivity: u8) -> DxParams {
    let mut params = DxParams {
        algorithm: 1,
        ..DxParams::default()
    };

    params.operators[0].velocity_sensitivity = velocity_sensitivity;
    params.operators[1] = DxOperatorParams {
        level: modulator_level,
        envelope: DxEnvelopeParams {
            rates: [99, 40, 40, 60],
            levels: [99, 90, 80, 0],
        },
        ..DxOperatorParams::default()
    };

    params
}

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

fn control(frame: u64, controller: u8, value: u8) -> PlanEvent {
    PlanEvent {
        frame,
        kind: PlanEventKind::Control {
            track: "voice".into(),
            controller,
            value,
        },
    }
}

fn plan(params: DxParams, events: Vec<PlanEvent>) -> RenderPlan {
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
            instrument: dx_plan(params, 0.0),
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
        hash: "dx".into(),
    }
}

fn render(plan: &RenderPlan, frames: usize) -> Vec<f32> {
    let mut engine = Engine::new(plan, OutputMode::Export).expect("engine");
    let mut out = vec![0.0f32; frames * 2];

    engine.process(&mut out);

    out
}

fn left(samples: &[f32], range: core::ops::Range<usize>) -> Vec<f32> {
    samples
        .iter()
        .step_by(2)
        .skip(range.start)
        .take(range.len())
        .copied()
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
    (-400..=400)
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

#[test]
fn a_sine_patch_sounds_at_the_note_from_a2_to_a7() {
    for (pitch, hertz) in [
        (45u8, 110.0),
        (57, 220.0),
        (69, 440.0),
        (81, 880.0),
        (93, 1_760.0),
        (105, 3_520.0),
    ] {
        let samples = render(
            &plan(sine_patch(), vec![note_on(0, 1, pitch, 100)]),
            RATE as usize,
        );
        let error = cents_error(&left(&samples, 4_800..48_000), hertz);

        assert!(error.abs() <= 3.0, "note {pitch}: {error:+.1} cents");
    }
}

#[cfg(debug_assertions)]
#[test]
fn sixteen_voice_chords_render_without_allocating() {
    let params = DxParams {
        voices: 16,
        ..modulated_patch(70, 2)
    };
    let events = (0..16u8)
        .map(|index| {
            note_on(
                u64::from(index) * 7,
                u64::from(index) + 1,
                40 + index * 3,
                90,
            )
        })
        .collect();
    let plan = plan(params, events);
    let mut engine = Engine::new(&plan, OutputMode::Export).expect("engine");
    let mut buffer = vec![0.0f32; 512 * 2];
    let mut loudest = 0.0f32;

    assert_no_alloc::assert_no_alloc(|| {
        for _ in 0..94 {
            engine.process(&mut buffer);
            loudest = buffer
                .iter()
                .fold(loudest, |peak, sample| peak.max(sample.abs()));
        }
    });

    assert!(loudest > 0.05, "the chord is silent");
    assert!(buffer.iter().all(|sample| sample.is_finite()));
}

#[test]
fn a_released_note_dies_away_and_a_held_one_rings() {
    let held = render(
        &plan(sine_patch(), vec![note_on(0, 1, 60, 100)]),
        RATE as usize * 2,
    );
    let released = render(
        &plan(
            sine_patch(),
            vec![note_on(0, 1, 60, 100), note_off(9_600, 1, 60)],
        ),
        RATE as usize * 2,
    );

    assert!(
        rms(&left(&held, 86_400..96_000)) > 0.05,
        "a held note must sustain"
    );
    assert!(
        rms(&left(&released, 86_400..96_000)) < 1.0e-3,
        "a released note must die away"
    );
}

#[test]
fn the_sustain_pedal_holds_a_released_note_until_it_lifts() {
    let pedalled = vec![
        control(0, 64, 127),
        note_on(0, 1, 60, 100),
        note_off(9_600, 1, 60),
        control(48_000, 64, 0),
    ];
    let samples = render(&plan(sine_patch(), pedalled), RATE as usize * 2);

    assert!(
        rms(&left(&samples, 38_400..48_000)) > 0.05,
        "the pedal must hold the note"
    );
    assert!(
        rms(&left(&samples, 86_400..96_000)) < 1.0e-3,
        "lifting the pedal releases it"
    );
}

#[test]
fn velocity_sensitivity_makes_harder_notes_louder() {
    let soft = render(
        &plan(modulated_patch(0, 7), vec![note_on(0, 1, 60, 30)]),
        24_000,
    );
    let hard = render(
        &plan(modulated_patch(0, 7), vec![note_on(0, 1, 60, 127)]),
        24_000,
    );

    assert!(rms(&left(&hard, 2_400..24_000)) > rms(&left(&soft, 2_400..24_000)) * 2.0);
}

#[test]
fn brightness_raises_the_modulators_and_the_upper_partials() {
    let dark = render(
        &plan(
            DxParams {
                brightness: 0.2,
                ..modulated_patch(60, 0)
            },
            vec![note_on(0, 1, 57, 100)],
        ),
        24_000,
    );
    let bright = render(
        &plan(
            DxParams {
                brightness: 0.8,
                ..modulated_patch(60, 0)
            },
            vec![note_on(0, 1, 57, 100)],
        ),
        24_000,
    );
    let upper = |samples: &[f32]| {
        (3..=8)
            .map(|harmonic| goertzel(&left(samples, 4_800..24_000), 220.0 * f64::from(harmonic)))
            .sum::<f64>()
    };

    assert!(
        upper(&bright) > upper(&dark) * 2.0,
        "brightness must open the spectrum"
    );
}

#[test]
fn the_modulation_wheel_adds_vibrato() {
    let still = render(
        &plan(sine_patch(), vec![note_on(0, 1, 69, 100)]),
        RATE as usize * 2,
    );
    let wheel = render(
        &plan(
            sine_patch(),
            vec![control(0, 1, 127), note_on(0, 1, 69, 100)],
        ),
        RATE as usize * 2,
    );
    let spread = |samples: &[f32]| {
        let channel = left(samples, 48_000..96_000);
        let crossings: Vec<usize> = channel
            .windows(2)
            .enumerate()
            .filter(|(_, pair)| pair[0] <= 0.0 && pair[1] > 0.0)
            .map(|(index, _)| index)
            .collect();
        let periods: Vec<f64> = crossings
            .windows(2)
            .map(|pair| (pair[1] - pair[0]) as f64)
            .collect();
        let mean = periods.iter().sum::<f64>() / periods.len() as f64;

        (periods
            .iter()
            .map(|period| (period - mean).powi(2))
            .sum::<f64>()
            / periods.len() as f64)
            .sqrt()
    };

    assert!(
        spread(&wheel) > spread(&still) + 0.05,
        "the wheel must modulate the pitch"
    );
}

#[test]
fn mono_mode_slides_between_overlapping_notes_with_one_voice() {
    let params = DxParams {
        mono: true,
        glide_s: 0.1,
        ..sine_patch()
    };
    let samples = render(
        &plan(
            params,
            vec![
                note_on(0, 1, 57, 100),
                note_on(24_000, 2, 69, 100),
                note_off(24_100, 1, 57),
            ],
        ),
        RATE as usize,
    );
    let end = left(&samples, 36_000..48_000);

    assert!(
        cents_error(&end, 440.0).abs() <= 3.0,
        "the slide must land on the new note"
    );
    assert!(
        goertzel(&end, 220.0) < goertzel(&end, 440.0) * 0.05,
        "mono mode must not keep the old note"
    );
}

#[test]
fn a_sample_and_hold_lfo_is_block_size_invariant() {
    let mut params = sine_patch();

    params.lfo.waveform = 5;
    params.lfo.rate = 90;
    params.lfo.pitch_depth = 99;
    params.lfo.pitch_sensitivity = 7;

    let plan = plan(params, vec![note_on(0, 1, 69, 100)]);
    let whole = checksum(&render_block_plan(&plan, 96_000, &[96_000]));

    for blocks in [&[128usize][..], &[4_096], &[1, 7, 23, 512]] {
        assert_eq!(
            checksum(&render_block_plan(&plan, 96_000, blocks)),
            whole,
            "blocks {blocks:?}"
        );
    }
}

#[test]
fn rendering_is_block_size_invariant() {
    let events = vec![
        note_on(0, 1, 48, 100),
        note_on(1_000, 2, 55, 80),
        control(2_000, 1, 90),
        note_off(20_000, 1, 48),
    ];
    let plan = plan(
        DxParams {
            voices: 4,
            ..modulated_patch(70, 3)
        },
        events,
    );
    let whole = checksum(&render_block_plan(&plan, 32_000, &[32_000]));

    for blocks in [&[1usize, 7, 128][..], &[23, 25], &[512]] {
        assert_eq!(
            checksum(&render_block_plan(&plan, 32_000, blocks)),
            whole,
            "blocks {blocks:?}"
        );
    }
}

#[test]
fn the_factory_rejects_out_of_range_patches() {
    let factory = DefaultInstrumentFactory::default();
    let mut too_many = DxParams::default();
    let mut bad_level = DxParams::default();

    too_many.operators.push(DxOperatorParams::default());
    bad_level.operators[2].level = 100;

    for params in [
        DxParams {
            algorithm: 0,
            ..DxParams::default()
        },
        DxParams {
            feedback: 8,
            ..DxParams::default()
        },
        DxParams {
            voices: 17,
            ..DxParams::default()
        },
        too_many,
        bad_level,
    ] {
        assert!(factory.create(&dx_plan(params, 0.0), RATE as f32).is_err());
    }
}

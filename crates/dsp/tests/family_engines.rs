use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::plan::*;
use nodaw_dsp::synth::{synth_plan, SynthParams};
use nodaw_dsp::testing::{checksum, render_block_plan};
use nodaw_dsp::wavetable::{wavetable_plan, WavetableParams};

#[cfg(feature = "plaits")]
use nodaw_dsp::plaits::{plaits_plan, PlaitsParams};

const RATE: u32 = 48_000;

fn base_plan() -> RenderPlan {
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
            instrument: synth_plan(SynthParams::default(), 0.0),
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
        events: Vec::new(),
        automation: Vec::new(),
        dependencies: Vec::new(),
        hash: "family".into(),
    }
}

fn plan_with(instrument: InstrumentPlan, pitch: u8) -> RenderPlan {
    let mut plan = base_plan();

    plan.tracks[0].instrument = instrument;
    plan.events = vec![
        PlanEvent {
            frame: 0,
            kind: PlanEventKind::NoteOn {
                track: "voice".into(),
                id: 1,
                pitch,
                velocity: 100,
                articulation: None,
                glide: false,
            },
        },
        PlanEvent {
            frame: RATE as u64 * 2,
            kind: PlanEventKind::NoteOff {
                track: "voice".into(),
                id: 1,
                pitch,
            },
        },
    ];

    plan
}

fn render(plan: &RenderPlan, frames: usize) -> Vec<f32> {
    let mut engine = Engine::new(plan, OutputMode::Export).expect("engine");
    let mut out = vec![0.0f32; frames * 2];

    engine.process(&mut out);

    out
}

fn goertzel(samples: &[f32], frequency: f32) -> f64 {
    let channel: Vec<f32> = samples.iter().step_by(2).copied().collect();
    let omega = std::f64::consts::TAU * frequency as f64 / RATE as f64;
    let coefficient = 2.0 * omega.cos();
    let mut s1 = 0.0f64;
    let mut s2 = 0.0f64;

    for sample in &channel {
        let s0 = *sample as f64 + coefficient * s1 - s2;

        s2 = s1;
        s1 = s0;
    }

    (s1 * s1 + s2 * s2 - coefficient * s1 * s2).sqrt() / channel.len() as f64
}

fn db(value: f64) -> f64 {
    20.0 * value.max(1.0e-12).log10()
}

fn strongest_harmonic(samples: &[f32], fundamental: f32) -> f64 {
    let mut strongest = 0.0f64;

    for harmonic in 1..=20 {
        strongest = strongest.max(goertzel(samples, fundamental * harmonic as f32));
    }

    strongest
}

fn cents_error(samples: &[f32], expected: f32) -> f64 {
    let mut best_cents = 0.0f64;
    let mut best_value = f64::MIN;

    for step in -200i32..=200 {
        let cents = step as f64;
        let frequency = expected as f64 * 2f64.powf(cents / 1200.0);
        let value = goertzel(samples, frequency as f32);

        if value > best_value {
            best_value = value;
            best_cents = cents;
        }
    }

    best_cents
}

#[test]
fn wavetable_tracks_the_note_pitch() {
    let plan = plan_with(
        wavetable_plan(
            WavetableParams {
                table: 0,
                position: 0.0,
                ..WavetableParams::default()
            },
            0.0,
        ),
        57,
    );
    let samples = render(&plan, RATE as usize);
    let fundamental = goertzel(&samples, 220.0);
    let non_harmonic = goertzel(&samples, 330.0);

    assert!(fundamental > 0.01, "silent wavetable render");
    assert!(
        db(non_harmonic / fundamental) < -30.0,
        "wavetable non-harmonic energy {} dB",
        db(non_harmonic / fundamental)
    );
}

#[test]
fn wavetable_mipmaps_keep_high_notes_clean() {
    let plan = plan_with(
        wavetable_plan(
            WavetableParams {
                table: 0,
                position: 0.0,
                ..WavetableParams::default()
            },
            0.0,
        ),
        105,
    );
    let samples = render(&plan, RATE as usize);
    let fundamental = goertzel(&samples, 3_520.0);
    let probe_a = goertzel(&samples, 1_280.0);
    let probe_b = goertzel(&samples, 2_240.0);

    assert!(fundamental > 0.005, "silent high wavetable render");
    assert!(
        db(probe_a.max(probe_b) / fundamental) < -35.0,
        "wavetable alias probes {} / {} dB",
        db(probe_a / fundamental),
        db(probe_b / fundamental)
    );
}

#[cfg(feature = "plaits")]
#[test]
fn plaits_renders_and_tracks_the_note_pitch() {
    let plan = plan_with(
        plaits_plan(
            PlaitsParams {
                engine: 0,
                voices: 1,
                ..PlaitsParams::default()
            },
            0.0,
        ),
        69,
    );
    let samples = render(&plan, RATE as usize);
    let fundamental = goertzel(&samples, 440.0);

    assert!(fundamental > 0.005, "silent plaits render");

    let non_harmonic = goertzel(&samples, 660.0);

    assert!(
        db(non_harmonic / fundamental) < -20.0,
        "plaits non-harmonic energy {} dB",
        db(non_harmonic / fundamental)
    );
}

#[cfg(feature = "plaits")]
#[test]
fn shipped_plaits_presets_hold_the_score_pitch() {
    let cases = [
        (
            "plaits modal engine (the former plaits/modal-bell)",
            PlaitsParams {
                engine: 20,
                harmonics: 0.5,
                timbre: 0.5,
                morph: 0.45,
                decay: 0.72,
                lpg_colour: 0.8,
                voices: 3,
                pitch_cents: 121.0,
                ..PlaitsParams::default()
            },
            25.0,
        ),
        (
            "plaits/plucked-string",
            PlaitsParams {
                engine: 19,
                harmonics: 0.35,
                timbre: 0.55,
                morph: 0.3,
                decay: 0.5,
                lpg_colour: 0.65,
                voices: 2,
                pitch_cents: -18.0,
                ..PlaitsParams::default()
            },
            35.0,
        ),
    ];

    for (name, params, tolerance) in cases {
        for pitch in [45u8, 69, 81] {
            let frequency = 440.0 * 2f32.powf((pitch as f32 - 69.0) / 12.0);
            let plan = plan_with(plaits_plan(params, 0.0), pitch);
            let samples = render(&plan, RATE as usize);
            let cents = cents_error(&samples, frequency);

            assert!(
                cents.abs() <= tolerance,
                "{name} at pitch {pitch}: {cents:.0} cents (tolerance {tolerance})"
            );
        }
    }
}

#[cfg(feature = "plaits")]
#[test]
fn plaits_physical_and_modal_engines_hold_pitch() {
    for (engine, pitch, frequency) in [
        (19u8, 45u8, 110.0f32),
        (19, 81, 880.0),
        (20, 57, 220.0),
        (20, 93, 1_760.0),
    ] {
        let plan = plan_with(
            plaits_plan(
                PlaitsParams {
                    engine,
                    voices: 1,
                    decay: 0.4,
                    ..PlaitsParams::default()
                },
                0.0,
            ),
            pitch,
        );
        let samples = render(&plan, RATE as usize / 4);
        let reference = strongest_harmonic(&samples, frequency);
        let peak = samples
            .iter()
            .fold(0.0f32, |peak, sample| peak.max(sample.abs()));

        assert!(
            peak > 0.02,
            "engine {engine} pitch {pitch} is silent (peak {peak})"
        );
        assert!(
            reference > 0.002,
            "engine {engine} pitch {pitch}: no energy at {frequency} Hz"
        );
    }
}

#[test]
fn families_are_block_size_invariant() {
    let plans = vec![plan_with(
        wavetable_plan(
            WavetableParams {
                morph_lfo_rate_hz: 0.5,
                morph_lfo_amount: 0.3,
                ..WavetableParams::default()
            },
            0.0,
        ),
        60,
    )];
    #[cfg(feature = "plaits")]
    let plans = {
        let mut plans = plans;

        plans.push(plan_with(plaits_plan(PlaitsParams::default(), 0.0), 60));
        plans
    };

    for (index, plan) in plans.iter().enumerate() {
        let reference = checksum(&render_block_plan(plan, RATE as usize, &[512]));
        let single = checksum(&render_block_plan(plan, RATE as usize, &[1]));
        let jittered = checksum(&render_block_plan(
            plan,
            RATE as usize,
            &[1, 7, 64, 1024, 33],
        ));
        let large = checksum(&render_block_plan(plan, RATE as usize, &[4096]));

        assert_eq!(
            reference, single,
            "family {index}: single-frame blocks differ"
        );
        assert_eq!(
            reference, jittered,
            "family {index}: jittered blocks differ"
        );
        assert_eq!(reference, large, "family {index}: large blocks differ");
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

fn performance_families() -> Vec<(&'static str, InstrumentPlan)> {
    let families = vec![
        ("synth", synth_plan(SynthParams::default(), 0.0)),
        ("wavetable", wavetable_plan(WavetableParams::default(), 0.0)),
    ];
    #[cfg(feature = "plaits")]
    let families = {
        let mut families = families;

        families.push(("plaits", plaits_plan(PlaitsParams::default(), 0.0)));
        families.push((
            "dx",
            nodaw_dsp::dx::dx_plan(nodaw_dsp::dx::DxParams::default(), 0.0),
        ));
        families
    };

    families
}

fn rms(samples: &[f32], range: core::ops::Range<usize>) -> f64 {
    let values: Vec<f64> = range.map(|frame| f64::from(samples[frame * 2])).collect();

    (values.iter().map(|value| value * value).sum::<f64>() / values.len() as f64).sqrt()
}

fn period_spread(samples: &[f32], range: core::ops::Range<usize>) -> f64 {
    let crossings: Vec<usize> = range
        .clone()
        .skip(1)
        .filter(|&frame| samples[(frame - 1) * 2] < 0.0 && samples[frame * 2] >= 0.0)
        .collect();
    let periods: Vec<f64> = crossings
        .windows(2)
        .map(|pair| (pair[1] - pair[0]) as f64)
        .collect();
    let mean = periods.iter().sum::<f64>() / periods.len().max(1) as f64;

    periods
        .iter()
        .map(|period| (period - mean).abs())
        .fold(0.0, f64::max)
        / mean.max(1.0)
}

#[test]
fn families_read_expression_vibrato_and_pedal_alike() {
    for (name, instrument) in performance_families() {
        let held = |events: Vec<PlanEvent>| {
            let mut plan = plan_with(instrument.clone(), 57);

            plan.tracks[0].gain_db = -18.0;
            plan.events.splice(0..0, events);
            plan.events.sort_by_key(|event| event.frame);
            render(&plan, RATE as usize * 3)
        };
        let full = held(Vec::new());
        let soft = held(vec![control(0, 11, 64)]);
        let ratio = rms(&soft, 24_000..48_000) / rms(&full, 24_000..48_000);

        assert!(
            (ratio - (64.0f64 / 127.0).powi(2)).abs() < 0.05,
            "{name}: CC11=64 plays at {ratio} of full, not on the MIDI curve"
        );

        let wobble = period_spread(&held(vec![control(0, 1, 127)]), 24_000..72_000);
        let still = period_spread(&full, 24_000..72_000);

        assert!(
            wobble > still + 0.01,
            "{name}: CC1 adds no vibrato ({wobble} vs {still})"
        );

        let pedalled = held(vec![control(0, 64, 127)]);
        let after_release = RATE as usize * 2 + 24_000..RATE as usize * 2 + 48_000;

        assert!(
            rms(&pedalled, after_release.clone()) > 4.0 * rms(&full, after_release),
            "{name}: CC64 does not hold the note past its release"
        );
    }
}

#[test]
fn performance_controls_are_block_size_invariant() {
    for (name, instrument) in performance_families() {
        let mut plan = plan_with(instrument, 60);

        plan.events.extend([
            control(100, 11, 30),
            control(4_000, 11, 120),
            control(9_000, 1, 127),
            control(30_000, 1, 0),
        ]);
        plan.events.sort_by_key(|event| event.frame);

        let reference = checksum(&render_block_plan(&plan, RATE as usize, &[512]));

        assert_eq!(
            reference,
            checksum(&render_block_plan(&plan, RATE as usize, &[1])),
            "{name}: single-frame blocks differ"
        );
        assert_eq!(
            reference,
            checksum(&render_block_plan(
                &plan,
                RATE as usize,
                &[1, 7, 64, 1024, 33]
            )),
            "{name}: jittered blocks differ"
        );
    }
}

#[test]
fn factories_reject_invalid_params() {
    let bad_table = WavetableParams {
        table: 99,
        ..WavetableParams::default()
    };

    assert!(bad_table.validate().is_err());

    #[cfg(feature = "plaits")]
    {
        let bad_plaits = PlaitsParams {
            engine: 99,
            ..PlaitsParams::default()
        };

        assert!(bad_plaits.validate().is_err());
    }
}

#[cfg(feature = "plaits")]
#[test]
fn every_plaits_engine_renders_reproducibly_across_runs_and_threads() {
    use nodaw_dsp::plaits::PLAITS_ENGINE_COUNT;

    for engine in 0..PLAITS_ENGINE_COUNT {
        let plan = plan_with(
            plaits_plan(
                PlaitsParams {
                    engine,
                    voices: 2,
                    ..PlaitsParams::default()
                },
                0.0,
            ),
            57,
        );
        let reference = checksum(&render(&plan, RATE as usize));

        assert_eq!(
            checksum(&render(&plan, RATE as usize)),
            reference,
            "engine {engine}: a second render in the same process differs"
        );

        let handles: Vec<_> = (0..4)
            .map(|_| {
                let plan = plan.clone();

                std::thread::spawn(move || checksum(&render(&plan, RATE as usize)))
            })
            .collect();

        for handle in handles {
            assert_eq!(
                handle.join().expect("render thread"),
                reference,
                "engine {engine}: a concurrent render differs"
            );
        }
    }
}

#[cfg(feature = "plaits")]
#[test]
fn every_plaits_engine_is_block_size_invariant() {
    for engine in 0..nodaw_dsp::plaits::PLAITS_ENGINE_COUNT {
        let plan = plan_with(
            plaits_plan(
                PlaitsParams {
                    engine,
                    ..PlaitsParams::default()
                },
                0.0,
            ),
            60,
        );
        let whole = checksum(&render_block_plan(&plan, 24_000, &[24_000]));

        for blocks in [&[128usize][..], &[1, 7, 23, 513]] {
            assert_eq!(
                checksum(&render_block_plan(&plan, 24_000, blocks)),
                whole,
                "engine {engine}, blocks {blocks:?}"
            );
        }
    }
}

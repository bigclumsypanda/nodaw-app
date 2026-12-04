use nodaw_dsp::dsp::Adsr;
use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::factories::DefaultInstrumentFactory;
use nodaw_dsp::instruments::EnvelopeParams;
use nodaw_dsp::patch::{parse_patch_text, patch_plan};
use nodaw_dsp::plan::*;
use nodaw_dsp::synth::{synth_plan, SynthParams};
use nodaw_dsp::wavetable::{wavetable_plan, WavetableParams};
use nodaw_dsp::{InstrumentFactory, SplitEventKind};

#[cfg(feature = "plaits")]
use nodaw_dsp::plaits::{plaits_plan, PlaitsParams};

const RATE: u32 = 48_000;
const SILENCE: f32 = 1.0e-4;
const NOTE_OFF_FRAME: u64 = RATE as u64 / 10;
const PEDAL: [(u64, u8); 2] = [(0, 127), (RATE as u64 / 2, 0)];

const PATCH_PLUCK: &str = "
osc saw level=0.8
filter lp cutoff=1200 res=1.2
env amp a=0.002 d=0.5 s=0.0 r=0.2 -> amp
gain level=0.9
";

fn pluck() -> EnvelopeParams {
    EnvelopeParams {
        attack_s: 0.002,
        decay_s: 0.5,
        sustain: 0.0,
        release_s: 0.2,
    }
}

fn families() -> Vec<(String, InstrumentPlan)> {
    let mut families = vec![
        (
            "synth poly".to_owned(),
            synth_plan(
                SynthParams {
                    amp_env: pluck(),
                    ..SynthParams::default()
                },
                0.0,
            ),
        ),
        (
            "synth mono".to_owned(),
            synth_plan(
                SynthParams {
                    amp_env: pluck(),
                    mono: true,
                    ..SynthParams::default()
                },
                0.0,
            ),
        ),
        (
            "wavetable".to_owned(),
            wavetable_plan(
                WavetableParams {
                    amp_env: pluck(),
                    ..WavetableParams::default()
                },
                0.0,
            ),
        ),
        (
            "patch".to_owned(),
            patch_plan(parse_patch_text(PATCH_PLUCK).expect("patch"), 0.0),
        ),
    ];

    #[cfg(feature = "plaits")]
    for engine in [7u8, 14, 20] {
        families.push((
            format!("plaits engine {engine}"),
            plaits_plan(
                PlaitsParams {
                    engine,
                    ..PlaitsParams::default()
                },
                0.0,
            ),
        ));
    }

    families
}

fn plan(instrument: InstrumentPlan, controls: &[(u64, u8)]) -> RenderPlan {
    let mut events = vec![
        PlanEvent {
            frame: 0,
            kind: PlanEventKind::NoteOn {
                track: "voice".into(),
                id: 1,
                pitch: 60,
                velocity: 100,
                articulation: None,
                glide: false,
            },
        },
        PlanEvent {
            frame: NOTE_OFF_FRAME,
            kind: PlanEventKind::NoteOff {
                track: "voice".into(),
                id: 1,
                pitch: 60,
            },
        },
    ];

    for &(frame, value) in controls {
        events.push(PlanEvent {
            frame,
            kind: PlanEventKind::Control {
                track: "voice".into(),
                controller: 64,
                value,
            },
        });
    }

    events.sort_by_key(|event| event.frame);

    RenderPlan {
        version: PLAN_VERSION,
        engine: "test".into(),
        gen: 1,
        sample_rate: RATE,
        duration_frames: RATE as u64,
        tempo_map: TempoMap {
            bpm: 120.0,
            changes: Vec::new(),
            meters: None,
        },
        tracks: vec![TrackPlan {
            id: "voice".into(),
            instrument,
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
        hash: "voice-release".into(),
    }
}

fn peak(samples: &[f32]) -> f32 {
    samples
        .iter()
        .fold(0.0f32, |peak, sample| peak.max(sample.abs()))
}

fn late_peak(name: &str, plan: &RenderPlan) -> f32 {
    let mut engine = Engine::new(plan, OutputMode::Export).expect("plan");
    let mut output = vec![0.0f32; RATE as usize * 5 * 2];

    engine.process(&mut output);

    let split = RATE as usize * 3 * 2;

    assert!(
        peak(&output[..split]) > 1.0e-3,
        "{name}: the note must sound at all"
    );

    peak(&output[split..])
}

#[test]
fn a_released_envelope_reaches_idle_within_its_release_time() {
    let mut envelope = Adsr::new(RATE as f32);

    envelope.set_times(0.002, 0.5, 0.0, 0.2);
    envelope.note_on(1.0);

    for _ in 0..NOTE_OFF_FRAME {
        envelope.tick();
    }

    envelope.note_off();

    for _ in 0..(RATE as f32 * 0.2) as usize + 1 {
        envelope.tick();
    }

    assert!(!envelope.is_active(), "still releasing after 0.2 s");
}

#[test]
fn every_family_falls_silent_after_a_short_note() {
    for (name, instrument) in families() {
        let tail = late_peak(&name, &plan(instrument, &[]));

        assert!(tail < SILENCE, "{name}: tail peak {tail}");
    }
}

#[test]
fn every_family_releases_keys_lifted_under_the_pedal_at_pedal_up() {
    for (name, instrument) in families() {
        let tail = late_peak(&name, &plan(instrument, &PEDAL));

        assert!(tail < SILENCE, "{name}: tail peak {tail}");
    }
}

#[cfg(feature = "plaits")]
#[test]
fn plaits_releases_pedal_held_keys_through_handle_event() {
    let factory = DefaultInstrumentFactory::default();
    let params = PlaitsParams {
        engine: 7,
        ..PlaitsParams::default()
    };
    let mut instrument = factory
        .create(&plaits_plan(params, 0.0), RATE as f32)
        .expect("plaits");
    let mut block = vec![0.0f32; 4_800 * 2];

    instrument.handle_event(SplitEventKind::Control {
        controller: 64,
        value: 127,
    });
    instrument.handle_event(SplitEventKind::NoteOn {
        id: 1,
        pitch: 60,
        velocity: 100,
        articulation: Articulation::Normal,
        glide: false,
    });
    instrument.render(&[], &mut block, RATE as f32);
    assert!(peak(&block) > 1.0e-3, "the note must sound at all");

    instrument.handle_event(SplitEventKind::NoteOff { id: 1, pitch: 60 });
    instrument.handle_event(SplitEventKind::Control {
        controller: 64,
        value: 0,
    });

    for _ in 0..30 {
        instrument.render(&[], &mut block, RATE as f32);
    }

    let mut late = 0.0f32;

    for _ in 0..5 {
        instrument.render(&[], &mut block, RATE as f32);
        late = late.max(peak(&block));
    }

    assert!(late < SILENCE, "tail peak {late}");
}

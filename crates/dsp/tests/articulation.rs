use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::instruments::EnvelopeParams;
use nodaw_dsp::plan::*;
use nodaw_dsp::synth::osc::OscWaveform;
use nodaw_dsp::synth::{synth_plan, OscParams, SynthParams};
use nodaw_dsp::wavetable::{wavetable_plan, WavetableParams};

#[cfg(feature = "plaits")]
use nodaw_dsp::plaits::{plaits_plan, PlaitsParams};

const RATE: u32 = 48_000;
const SECOND: u64 = RATE as u64;
const SECOND_NOTE: u64 = SECOND / 2;
const OVERLAP: u64 = 384;
const GLIDE_S: f32 = 0.1;

fn sine_synth() -> SynthParams {
    SynthParams {
        osc1: OscParams {
            waveform: OscWaveform::Sine,
            level: 0.8,
            ..OscParams::default()
        },
        osc2: OscParams {
            level: 0.0,
            ..OscParams::default()
        },
        amp_env: EnvelopeParams {
            attack_s: 0.002,
            decay_s: 0.3,
            sustain: 0.7,
            release_s: 0.05,
        },
        glide_s: GLIDE_S,
        ..SynthParams::default()
    }
}

fn note_on(
    frame: u64,
    id: u64,
    pitch: u8,
    articulation: Option<Articulation>,
    glide: bool,
) -> PlanEvent {
    PlanEvent {
        frame,
        kind: PlanEventKind::NoteOn {
            track: "voice".into(),
            id,
            pitch,
            velocity: 100,
            articulation,
            glide,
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

fn pair(instrument: InstrumentPlan, second: (u8, Option<Articulation>, bool)) -> RenderPlan {
    let (pitch, articulation, glide) = second;
    let connected = glide || articulation == Some(Articulation::Legato);
    let first_end = if connected {
        SECOND_NOTE + OVERLAP
    } else {
        SECOND_NOTE
    };
    let mut events = vec![
        note_on(0, 1, 60, None, false),
        note_off(first_end, 1, 60),
        note_on(SECOND_NOTE, 2, pitch, articulation, glide),
        note_off(SECOND, 2, pitch),
    ];

    events.sort_by_key(|event| event.frame);

    RenderPlan {
        version: PLAN_VERSION,
        engine: "test".into(),
        gen: 1,
        sample_rate: RATE,
        duration_frames: 2 * SECOND,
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
        hash: "articulation".into(),
    }
}

fn render(plan: &RenderPlan) -> Vec<f32> {
    let mut engine = Engine::new(plan, OutputMode::Export).expect("plan");
    let mut output = vec![0.0f32; plan.duration_frames as usize * 2];

    engine.process(&mut output);

    output
}

fn rms(samples: &[f32], from: u64, to: u64) -> f32 {
    let window = &samples[from as usize * 2..to as usize * 2];

    (window.iter().map(|sample| sample * sample).sum::<f32>() / window.len() as f32).sqrt()
}

fn attack_rise(samples: &[f32]) -> f32 {
    let before = rms(samples, SECOND_NOTE - 1_920, SECOND_NOTE);
    let after = (0..12)
        .map(|step| {
            let from = SECOND_NOTE + step * 240;

            rms(samples, from, from + 240)
        })
        .fold(0.0f32, f32::max);

    after / before
}

fn pitch_hz(samples: &[f32], from: u64, to: u64) -> f32 {
    let left: Vec<f32> = samples[from as usize * 2..to as usize * 2]
        .iter()
        .step_by(2)
        .copied()
        .collect();
    let correlation = |lag: usize| {
        let (head, tail) = (&left[..left.len() - lag], &left[lag..]);
        let cross: f32 = head.iter().zip(tail).map(|(a, b)| a * b).sum();
        let energy =
            head.iter().map(|a| a * a).sum::<f32>() * tail.iter().map(|b| b * b).sum::<f32>();

        cross / energy.sqrt().max(1.0e-12)
    };
    let lags: Vec<f32> = (0..RATE as usize / 80).map(correlation).collect();
    let lag = (RATE as usize / 1_200..lags.len() - 1)
        .find(|&lag| lags[lag] > 0.8 && lags[lag] >= lags[lag - 1] && lags[lag] >= lags[lag + 1])
        .unwrap_or(1);

    RATE as f32 / lag as f32
}

fn peak(samples: &[f32]) -> f32 {
    samples
        .iter()
        .fold(0.0f32, |peak, sample| peak.max(sample.abs()))
}

#[test]
fn a_legato_pair_has_one_attack_and_a_plain_pair_two() {
    let plain = render(&pair(synth_plan(sine_synth(), 0.0), (60, None, false)));
    let legato = render(&pair(
        synth_plan(sine_synth(), 0.0),
        (60, Some(Articulation::Legato), false),
    ));

    let (plain_rise, legato_rise) = (attack_rise(&plain), attack_rise(&legato));

    assert!(
        plain_rise > 1.2,
        "a retriggered note must attack again (rise {plain_rise})"
    );
    assert!(
        legato_rise < 1.1,
        "a legato note must not retrigger (rise {legato_rise})"
    );
}

#[test]
fn a_legato_voice_still_releases_on_its_own_note_off() {
    let samples = render(&pair(
        synth_plan(sine_synth(), 0.0),
        (60, Some(Articulation::Legato), false),
    ));
    let held =
        peak(&samples[(SECOND_NOTE + OVERLAP + 4_800) as usize * 2..(SECOND - 4_800) as usize * 2]);
    let after = peak(&samples[(SECOND + 9_600) as usize * 2..]);

    assert!(
        held > 0.1,
        "the second note must keep sounding past the first note-off ({held})"
    );
    assert!(
        after < 1.0e-4,
        "the voice must release on the second note-off ({after})"
    );
}

fn glide_lands_on_target(name: &str, instrument: InstrumentPlan) {
    let samples = render(&pair(instrument, (67, None, true)));
    let glide_frames = (GLIDE_S * RATE as f32) as u64;
    let before = pitch_hz(&samples, SECOND_NOTE - 9_600, SECOND_NOTE - 2_400);
    let middle = pitch_hz(
        &samples,
        SECOND_NOTE + glide_frames / 2 - 960,
        SECOND_NOTE + glide_frames / 2 + 960,
    );
    let landed = pitch_hz(
        &samples,
        SECOND_NOTE + glide_frames + 960,
        SECOND_NOTE + glide_frames + 9_600,
    );

    assert!(
        (before - 261.6).abs() / 261.6 < 0.02,
        "{name}: before {before} Hz"
    );
    assert!(
        middle > 275.0 && middle < 380.0,
        "{name}: mid-slide {middle} Hz"
    );
    assert!(
        (landed - 392.0).abs() / 392.0 < 0.02,
        "{name}: after the glide {landed} Hz"
    );
}

#[test]
fn a_glide_lands_on_the_target_pitch_within_the_glide_time() {
    glide_lands_on_target("synth", synth_plan(sine_synth(), 0.0));
    #[cfg(feature = "plaits")]
    glide_lands_on_target(
        "dx",
        nodaw_dsp::dx::dx_plan(
            nodaw_dsp::dx::DxParams {
                glide_s: GLIDE_S,
                ..nodaw_dsp::dx::DxParams::default()
            },
            0.0,
        ),
    );
    glide_lands_on_target(
        "wavetable",
        wavetable_plan(
            WavetableParams {
                glide_s: GLIDE_S,
                ..WavetableParams::default()
            },
            0.0,
        ),
    );

    #[cfg(feature = "plaits")]
    glide_lands_on_target(
        "plaits",
        plaits_plan(
            PlaitsParams {
                engine: 0,
                glide_s: GLIDE_S,
                ..PlaitsParams::default()
            },
            0.0,
        ),
    );
}

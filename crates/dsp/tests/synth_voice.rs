use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::instruments::EnvelopeParams;
use nodaw_dsp::plan::*;
use nodaw_dsp::synth::{synth_plan, SynthParams};
use nodaw_dsp::testing::{checksum, render_block_plan};

fn plan_with(params: SynthParams, events: Vec<PlanEvent>) -> RenderPlan {
    let mut plan = base_plan();
    plan.tracks[0].instrument = synth_plan(params, 0.0);
    plan.events = events;
    plan.duration_frames = INTERNAL_SAMPLE_RATE as u64 * 4;

    plan
}

fn base_plan() -> RenderPlan {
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
            id: "synth".into(),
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
        hash: "synth-test".into(),
    }
}

fn note_on(frame: u64, id: u64, pitch: u8, velocity: u8) -> PlanEvent {
    PlanEvent {
        frame,
        kind: PlanEventKind::NoteOn {
            track: "synth".into(),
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
            track: "synth".into(),
            id,
            pitch,
        },
    }
}

fn control(frame: u64, controller: u8, value: u8) -> PlanEvent {
    PlanEvent {
        frame,
        kind: PlanEventKind::Control {
            track: "synth".into(),
            controller,
            value,
        },
    }
}

fn goertzel(samples: &[f32], frequency: f32, sample_rate: f32) -> f32 {
    let omega = core::f64::consts::TAU * (frequency as f64) / (sample_rate as f64);
    let coeff = 2.0 * omega.cos();
    let mut s1 = 0.0f64;
    let mut s2 = 0.0f64;

    for &sample in samples {
        let s0 = sample as f64 + coeff * s1 - s2;
        s2 = s1;
        s1 = s0;
    }

    ((s1 * s1 + s2 * s2 - coeff * s1 * s2).max(0.0)).sqrt() as f32
}

fn render_engine(plan: &RenderPlan, frames: usize) -> Vec<f32> {
    let mut engine = Engine::new(plan, OutputMode::Export).expect("plan");
    let mut output = vec![0.0f32; frames * 2];
    engine.process(&mut output);

    output
}

fn peak(samples: &[f32]) -> f32 {
    samples
        .iter()
        .fold(0.0f32, |peak, sample| peak.max(sample.abs()))
}

fn rms(samples: &[f32]) -> f32 {
    if samples.is_empty() {
        return 0.0;
    }

    (samples.iter().map(|sample| sample * sample).sum::<f32>() / samples.len() as f32).sqrt()
}

#[test]
fn polyblep_saw_keeps_aliasing_low() {
    let params = SynthParams {
        osc1: nodaw_dsp::synth::OscParams {
            waveform: nodaw_dsp::synth::osc::OscWaveform::Saw,
            level: 0.9,
            ..Default::default()
        },
        filter: nodaw_dsp::synth::SynthFilterParams {
            cutoff_hz: 20_000.0,
            env_amount: 0.0,
            ..Default::default()
        },
        amp_env: EnvelopeParams {
            attack_s: 0.002,
            decay_s: 0.0,
            sustain: 1.0,
            release_s: 0.01,
        },
        velocity_amp: 0.0,
        ..SynthParams::default()
    };

    let pitch = 105u8;
    let plan = plan_with(params, vec![note_on(0, 1, pitch, 127)]);
    let output = render_engine(&plan, 48_000);
    let left: Vec<f32> = output.iter().step_by(2).copied().collect();

    let fundamental = goertzel(&left, 3_520.0, INTERNAL_SAMPLE_RATE as f32);
    let alias_2240 = goertzel(&left, 2_240.0, INTERNAL_SAMPLE_RATE as f32);
    let alias_1280 = goertzel(&left, 1_280.0, INTERNAL_SAMPLE_RATE as f32);
    let alias = alias_2240.max(alias_1280);
    let relative_db = 20.0 * (alias / fundamental.max(1.0e-9)).log10();

    println!(
        "[nodaw] synth saw A7: fundamental {fundamental:.3}, alias {alias:.3}, {relative_db:.1} dB"
    );

    assert!(
        relative_db < -35.0,
        "polyBLEP saw aliasing too high: {relative_db:.1} dB"
    );
}

#[test]
fn unison_spread_widens_the_stereo_image() {
    let params = SynthParams {
        unison: 4,
        detune_cents: 25.0,
        spread: 1.0,
        amp_env: EnvelopeParams {
            sustain: 1.0,
            decay_s: 0.0,
            ..Default::default()
        },
        ..SynthParams::default()
    };

    let plan = plan_with(params, vec![note_on(0, 1, 60, 110)]);
    let output = render_engine(&plan, 24_000);
    let left: Vec<f32> = output.iter().step_by(2).copied().collect();
    let right: Vec<f32> = output.iter().skip(1).step_by(2).copied().collect();
    let mut dot = 0.0f32;
    let mut ll = 0.0f32;
    let mut rr = 0.0f32;

    for (l, r) in left.iter().zip(right.iter()) {
        dot += l * r;
        ll += l * l;
        rr += r * r;
    }

    let correlation = dot / (ll.sqrt() * rr.sqrt()).max(1.0e-9);

    assert!(
        rms(&left) > 0.01 && rms(&right) > 0.01,
        "one channel is silent"
    );
    assert!(
        correlation < 0.98,
        "unison spread did not widen the image: {correlation:.3}"
    );
}

#[test]
fn mono_legato_glides_without_retriggering() {
    let params = SynthParams {
        mono: true,
        legato: true,
        glide_s: 0.05,
        amp_env: EnvelopeParams {
            attack_s: 0.05,
            decay_s: 0.0,
            sustain: 1.0,
            release_s: 0.05,
        },
        velocity_amp: 0.0,
        ..SynthParams::default()
    };

    let events = vec![
        note_on(0, 1, 60, 110),
        note_on(12_000, 2, 67, 110),
        note_off(24_000, 2, 67),
        note_off(30_000, 1, 60),
    ];
    let output = render_engine(&plan_with(params, events), 40_000);
    let left: Vec<f32> = output.iter().step_by(2).copied().collect();

    let transition = &left[11_800..12_600];
    let envelope_dip = rms(transition) / rms(&left[6_000..7_000]).max(1.0e-9);

    assert!(
        envelope_dip > 0.5,
        "legato note change restarted the envelope (dip {envelope_dip:.2})"
    );

    assert!(rms(&left[36_000..39_000]) < rms(&left[20_000..21_000]).max(1.0e-9) * 0.5);
}

#[test]
fn voice_stealing_stays_bounded_under_note_pressure() {
    let params = SynthParams {
        amp_env: EnvelopeParams {
            sustain: 1.0,
            decay_s: 0.0,
            ..Default::default()
        },
        ..SynthParams::default()
    };

    let mut events = Vec::new();

    for note in 0..40u64 {
        events.push(note_on(note * 128, note + 1, 40 + (note as u8 % 40), 100));
    }

    let output = render_engine(&plan_with(params, events), 20_000);

    assert!(output.iter().all(|sample| sample.is_finite()));
    assert!(peak(&output) <= 4.0, "voice sum exceeded the ceiling");
}

#[test]
fn resonant_filter_is_bounded_and_sustain_follows_cc64() {
    let params = SynthParams {
        noise_level: 0.5,
        filter: nodaw_dsp::synth::SynthFilterParams {
            resonance: 8.0,
            env_amount: 1.0,
            env_octaves: 4.0,
            ..Default::default()
        },
        amp_env: EnvelopeParams {
            sustain: 1.0,
            ..Default::default()
        },
        ..SynthParams::default()
    };

    let events = vec![
        note_on(0, 1, 36, 120),
        control(4_800, 64, 127),
        note_off(9_600, 1, 36),
    ];
    let output = render_engine(&plan_with(params, events), 24_000);

    assert!(output.iter().all(|sample| sample.is_finite()));
    assert!(peak(&output) <= 4.0);

    let held = rms(&output[14_400 * 2..16_800 * 2]);

    assert!(held > 1.0e-4, "sustain pedal did not hold the note");
}

#[test]
fn synth_is_block_size_invariant() {
    let params = SynthParams {
        unison: 3,
        spread: 0.7,
        filter: nodaw_dsp::synth::SynthFilterParams {
            env_amount: 0.8,
            ..Default::default()
        },
        lfo: nodaw_dsp::synth::SynthLfoParams {
            pitch_semitones: 0.4,
            filter_amount: 0.3,
            ..Default::default()
        },
        velocity_amp: 0.4,
        ..SynthParams::default()
    };

    let events = vec![
        note_on(0, 1, 52, 100),
        note_on(1_000, 2, 59, 90),
        note_off(9_000, 1, 52),
        note_off(14_000, 2, 59),
    ];
    let plan = plan_with(params, events);
    let frames = 20_000;
    let single = render_block_plan(&plan, frames, &[1]);
    let uniform = render_block_plan(&plan, frames, &[256]);
    let jittered = render_block_plan(&plan, frames, &[64, 1_000, 7, 333]);

    assert_eq!(checksum(&single), checksum(&uniform));
    assert_eq!(checksum(&uniform), checksum(&jittered));
}

#[test]
fn factory_rejects_invalid_synth_params() {
    let params = SynthParams {
        unison: 0,
        ..SynthParams::default()
    };
    let plan = plan_with(params, vec![]);
    let Err(error) = Engine::new(&plan, OutputMode::Export) else {
        panic!("plan with unison 0 must be rejected");
    };

    assert!(error.to_string().contains("unison"), "{error}");

    let params = SynthParams {
        filter: nodaw_dsp::synth::SynthFilterParams {
            cutoff_hz: 50_000.0,
            ..Default::default()
        },
        ..SynthParams::default()
    };
    let plan = plan_with(params, vec![]);
    let Err(error) = Engine::new(&plan, OutputMode::Export) else {
        panic!("plan with cutoff 50 kHz must be rejected");
    };

    assert!(error.to_string().contains("cutoffHz"), "{error}");
}

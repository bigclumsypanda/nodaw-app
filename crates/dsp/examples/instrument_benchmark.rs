use std::time::Instant;

use nodaw_dsp::drums::{drum_plan, DrumParams};
use nodaw_dsp::dx::{dx_plan, DxParams};
use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::instruments::EnvelopeParams;
use nodaw_dsp::patch::{parse_patch_text, patch_plan};
use nodaw_dsp::plaits::{plaits_plan, PlaitsParams};
use nodaw_dsp::plan::*;
use nodaw_dsp::synth::{synth_plan, SynthParams};
use nodaw_dsp::wavetable::{wavetable_plan, WavetableParams};

const SECONDS: u64 = 10;
const BLOCK: usize = 256;

fn synth_track_params(detune: f32) -> SynthParams {
    SynthParams {
        unison: 2,
        detune_cents: 12.0 + detune,
        spread: 0.6,
        filter: nodaw_dsp::synth::SynthFilterParams {
            cutoff_hz: 2_500.0,
            env_amount: 0.5,
            ..Default::default()
        },
        amp_env: EnvelopeParams {
            attack_s: 0.01,
            decay_s: 0.3,
            sustain: 0.8,
            release_s: 0.2,
        },
        ..Default::default()
    }
}

fn main() {
    let mut tracks = Vec::new();
    let mut events = Vec::new();
    let mut note_id = 0u64;

    for index in 0..8 {
        let id = format!("synth{index}");
        tracks.push(TrackPlan {
            id: id.clone(),
            instrument: synth_plan(synth_track_params(index as f32), -8.0),
            gain_db: 0.0,
            pan: 0.0,
            mute: false,
            solo: false,
            bus: "music".into(),
            sends: Vec::new(),
            inserts: Vec::new(),
        });

        for step in 0..SECONDS * 8 {
            note_id += 1;
            let frame = step * 6_000;

            events.push(PlanEvent {
                frame,
                kind: PlanEventKind::NoteOn {
                    track: id.clone(),
                    id: note_id,
                    pitch: 40 + (step % 24) as u8,
                    velocity: 100,
                    articulation: None,
                    glide: false,
                },
            });
            events.push(PlanEvent {
                frame: frame + 3_000,
                kind: PlanEventKind::NoteOff {
                    track: id.clone(),
                    id: note_id,
                    pitch: 40 + (step % 24) as u8,
                },
            });
        }
    }

    let families: [(&str, nodaw_dsp::plan::InstrumentPlan); 5] = [
        (
            "dx",
            dx_plan(
                DxParams {
                    voices: 4,
                    ..DxParams::default()
                },
                -8.0,
            ),
        ),
        (
            "wt",
            wavetable_plan(
                WavetableParams {
                    voices: 4,
                    ..WavetableParams::default()
                },
                -8.0,
            ),
        ),
        (
            "pl",
            plaits_plan(
                PlaitsParams {
                    voices: 4,
                    ..PlaitsParams::default()
                },
                -8.0,
            ),
        ),
        (
            "rg",
            nodaw_dsp::rings::rings_plan(
                nodaw_dsp::rings::RingsParams {
                    model: nodaw_dsp::rings::RingsModel::Sympathetic,
                    voices: 4,
                    ..nodaw_dsp::rings::RingsParams::default()
                },
                -8.0,
            ),
        ),
        (
            "el",
            nodaw_dsp::elements::elements_plan(
                nodaw_dsp::elements::ElementsParams {
                    bow: 0.8,
                    strike: 0.3,
                    voices: 4,
                    ..nodaw_dsp::elements::ElementsParams::default()
                },
                -8.0,
            ),
        ),
    ];

    for (name, instrument) in families {
        tracks.push(TrackPlan {
            id: name.into(),
            instrument,
            gain_db: 0.0,
            pan: 0.0,
            mute: false,
            solo: false,
            bus: "music".into(),
            sends: Vec::new(),
            inserts: Vec::new(),
        });

        for step in 0..SECONDS * 8 {
            note_id += 1;
            let frame = step * 6_000;

            events.push(PlanEvent {
                frame,
                kind: PlanEventKind::NoteOn {
                    track: name.into(),
                    id: note_id,
                    pitch: 52 + (step % 12) as u8,
                    velocity: 100,
                    articulation: None,
                    glide: false,
                },
            });
            events.push(PlanEvent {
                frame: frame + 3_000,
                kind: PlanEventKind::NoteOff {
                    track: name.into(),
                    id: note_id,
                    pitch: 52 + (step % 12) as u8,
                },
            });
        }
    }

    let drum_id = "drums".to_string();
    tracks.push(TrackPlan {
        id: drum_id.clone(),
        instrument: drum_plan(DrumParams::default(), -4.0),
        gain_db: 0.0,
        pan: 0.0,
        mute: false,
        solo: false,
        bus: "drums".into(),
        sends: Vec::new(),
        inserts: Vec::new(),
    });

    for step in 0..SECONDS * 4 {
        note_id += 1;
        let note = if step % 4 == 0 { 36 } else { 42 };

        events.push(PlanEvent {
            frame: step * 12_000,
            kind: PlanEventKind::NoteOn {
                track: drum_id.clone(),
                id: note_id,
                pitch: note,
                velocity: 110,
                articulation: None,
                glide: false,
            },
        });
    }

    let pad_text = r#"
osc saw level=0.5
osc saw level=0.35 fine=9
filter lp cutoff=900 res=1.1
env fenv a=0.6 d=0.8 s=0.6 r=0.9 -> filter.cutoff amount=2.2
env amp a=0.4 d=0.5 s=0.85 r=0.9 -> amp
lfo wobble shape=sine rate=0.5 -> filter.cutoff amount=0.5
gain level=0.9
"#;
    let patch_id = "pad".to_string();
    tracks.push(TrackPlan {
        id: patch_id.clone(),
        instrument: patch_plan(parse_patch_text(pad_text).expect("patch"), -6.0),
        gain_db: 0.0,
        pan: 0.0,
        mute: false,
        solo: false,
        bus: "music".into(),
        sends: Vec::new(),
        inserts: Vec::new(),
    });

    note_id += 1;
    events.push(PlanEvent {
        frame: 0,
        kind: PlanEventKind::NoteOn {
            track: patch_id,
            id: note_id,
            pitch: 48,
            velocity: 100,
            articulation: None,
            glide: false,
        },
    });

    events.sort_by_key(|event| event.frame);

    let plan = RenderPlan {
        version: PLAN_VERSION,
        engine: "benchmark".into(),
        gen: 1,
        sample_rate: INTERNAL_SAMPLE_RATE,
        duration_frames: SECONDS * INTERNAL_SAMPLE_RATE as u64,
        tempo_map: TempoMap {
            bpm: 120.0,
            changes: Vec::new(),
            meters: None,
        },
        tracks,
        buses: vec![
            BusPlan {
                id: "music".into(),
                gain_db: 0.0,
                pan: 0.0,
                mute: false,
                output: "master".into(),
                inserts: Vec::new(),
            },
            BusPlan {
                id: "drums".into(),
                gain_db: 0.0,
                pan: 0.0,
                mute: false,
                output: "master".into(),
                inserts: Vec::new(),
            },
        ],
        master: MasterPlan {
            gain_db: -1.0,
            inserts: Vec::new(),
        },
        events,
        automation: Vec::new(),
        dependencies: Vec::new(),
        hash: "instrument-benchmark".into(),
    };

    let mut engine = Engine::new(&plan, OutputMode::Export).expect("benchmark plan");
    let mut buffer = vec![0.0f32; BLOCK * 2];
    let blocks = (SECONDS * INTERNAL_SAMPLE_RATE as u64) / BLOCK as u64;
    let started = Instant::now();

    for _ in 0..blocks {
        engine.process(&mut buffer);
    }

    let elapsed = started.elapsed().as_secs_f64();
    let audio_seconds = blocks as f64 * BLOCK as f64 / INTERNAL_SAMPLE_RATE as f64;
    let peak = buffer
        .iter()
        .fold(0.0f32, |peak, sample| peak.max(sample.abs()));

    println!(
        "[nodaw] instrument benchmark: 8 synth tracks (unison 2, 16 voices), 6-op FM/wavetable/Plaits/resonator/modal voice (up to 2 sounding each), 1 drum kit, 1 patch pad; {audio_seconds:.1} s audio in {elapsed:.2} s -> {:.1}x realtime (last-block peak {peak:.3})",
        audio_seconds / elapsed
    );
}

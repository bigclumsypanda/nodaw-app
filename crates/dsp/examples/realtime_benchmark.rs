use std::time::Instant;

use nodaw_dsp::effects::{test_delay_plan, test_filter_plan};
use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::instruments::{
    test_instrument_plan, EnvelopeParams, FilterKind, FilterParams, TEST_SINE,
};
use nodaw_dsp::plan::*;

const CALLBACK_FRAMES: usize = 256;
const CALLBACKS: usize = 12_000;
const TRACKS: usize = 8;
const VOICES: usize = 32;

fn plan() -> RenderPlan {
    let mut events = Vec::new();

    for track in 0..TRACKS {
        let id = format!("track{track}");
        let start = track as u64 * 64;

        for voice in 0..VOICES {
            let pitch = 36 + (voice as u8 * 3) % 60;
            events.push(PlanEvent {
                frame: start + voice as u64 * 7,
                kind: PlanEventKind::NoteOn {
                    id: 0,
                    track: id.clone(),
                    pitch,
                    velocity: 90,
                    articulation: None,
                    glide: false,
                },
            });
        }
    }

    events.sort_by_key(|event| event.frame);

    RenderPlan {
        version: PLAN_VERSION,
        engine: "bench".into(),
        gen: 1,
        sample_rate: INTERNAL_SAMPLE_RATE,
        duration_frames: (CALLBACKS * CALLBACK_FRAMES) as u64,
        tempo_map: TempoMap {
            bpm: 120.0,
            changes: Vec::new(),
            meters: None,
        },
        tracks: (0..TRACKS)
            .map(|track| TrackPlan {
                id: format!("track{track}"),
                instrument: test_instrument_plan(
                    TEST_SINE,
                    -18.0,
                    EnvelopeParams {
                        attack_s: 0.01,
                        decay_s: 0.1,
                        sustain: 0.8,
                        release_s: 0.2,
                    },
                    FilterParams {
                        kind: FilterKind::Lowpass,
                        cutoff_hz: 6_000.0,
                        resonance: 0.7,
                    },
                ),
                gain_db: -8.0,
                pan: 0.0,
                mute: false,
                solo: false,
                bus: if track % 2 == 0 {
                    "music".into()
                } else {
                    "drums".into()
                },
                sends: vec![SendPlan {
                    bus: "fx".into(),
                    gain_db: -12.0,
                }],
                inserts: if track % 3 == 0 {
                    vec![test_filter_plan(4_000.0, 0.8)]
                } else if track % 3 == 1 {
                    vec![test_delay_plan(240, 0.3, 0.4)]
                } else {
                    Vec::new()
                },
            })
            .collect(),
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
            BusPlan {
                id: "fx".into(),
                gain_db: -6.0,
                pan: 0.0,
                mute: false,
                output: "master".into(),
                inserts: Vec::new(),
            },
        ],
        master: MasterPlan {
            gain_db: -2.0,
            inserts: Vec::new(),
        },
        events,
        automation: Vec::new(),
        dependencies: Vec::new(),
        hash: "test-plan".into(),
    }
}

fn main() {
    let plan = plan();
    let mut engine = Engine::new(&plan, OutputMode::Export).expect("plan");
    let mut buffer = vec![0.0f32; CALLBACK_FRAMES * 2];
    let mut durations = Vec::with_capacity(CALLBACKS);

    for _ in 0..CALLBACKS {
        let started = Instant::now();
        engine.process(&mut buffer);
        durations.push(started.elapsed().as_secs_f64() * 1_000_000.0);
    }

    durations.sort_by(|left, right| left.total_cmp(right));
    let mean = durations.iter().sum::<f64>() / durations.len() as f64;
    let p99 = durations[(durations.len() as f64 * 0.99) as usize];
    let max = durations[durations.len() - 1];
    let callback_budget_us = CALLBACK_FRAMES as f64 / INTERNAL_SAMPLE_RATE as f64 * 1_000_000.0;
    let cpu_percent = mean / callback_budget_us * 100.0;

    println!(
        "{{\"tracks\": {TRACKS}, \"voicesPerTrack\": {VOICES}, \"callbackFrames\": {CALLBACK_FRAMES}, \"callbacks\": {CALLBACKS}, \"meanUs\": {mean:.2}, \"p99Us\": {p99:.2}, \"maxUs\": {max:.2}, \"budgetUs\": {callback_budget_us:.2}, \"cpuPercent\": {cpu_percent:.2}, \"underThirtyPercent\": {}}}",
        cpu_percent < 30.0,
    );
}

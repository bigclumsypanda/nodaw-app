use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::fx;
use nodaw_dsp::instruments::{
    test_instrument_plan, EnvelopeParams, FilterKind, FilterParams, TEST_SINE,
};
use nodaw_dsp::plan::*;
use nodaw_dsp::testing::{checksum, render_block_plan};

const FRAMES: u64 = 48_000;
const TONE_PITCH: u8 = 69;

fn params<T: serde::Serialize>(value: &T) -> serde_json::Value {
    serde_json::to_value(value).expect("params")
}

fn note_on(track: &str, frame: u64, id: u64) -> PlanEvent {
    PlanEvent {
        frame,
        kind: PlanEventKind::NoteOn {
            track: track.into(),
            id,
            pitch: TONE_PITCH,
            velocity: 100,
            articulation: None,
            glide: false,
        },
    }
}

fn note_off(track: &str, frame: u64, id: u64) -> PlanEvent {
    PlanEvent {
        frame,
        kind: PlanEventKind::NoteOff {
            track: track.into(),
            id,
            pitch: TONE_PITCH,
        },
    }
}

fn tone_track(id: &str, pan: f32, inserts: Vec<InsertPlan>) -> TrackPlan {
    TrackPlan {
        id: id.into(),
        instrument: test_instrument_plan(
            TEST_SINE,
            -6.0,
            EnvelopeParams {
                attack_s: 0.005,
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
        gain_db: 0.0,
        pan,
        mute: false,
        solo: false,
        bus: "master".into(),
        sends: Vec::new(),
        inserts,
    }
}

fn base_plan(tracks: Vec<TrackPlan>, events: Vec<PlanEvent>, duration_frames: u64) -> RenderPlan {
    RenderPlan {
        version: PLAN_VERSION,
        engine: "fx-space".into(),
        gen: 1,
        sample_rate: INTERNAL_SAMPLE_RATE,
        duration_frames,
        tempo_map: TempoMap {
            bpm: 120.0,
            changes: Vec::new(),
            meters: None,
        },
        tracks,
        buses: Vec::new(),
        master: MasterPlan {
            gain_db: 0.0,
            inserts: Vec::new(),
        },
        events,
        automation: Vec::new(),
        dependencies: Vec::new(),
        hash: "fx-space".into(),
    }
}

fn burst_plan(inserts: Vec<InsertPlan>, frames: u64, on: u64, off: u64) -> RenderPlan {
    base_plan(
        vec![tone_track("tone", 0.0, inserts)],
        vec![note_on("tone", on, 1), note_off("tone", off, 1)],
        frames,
    )
}

fn render(plan: &RenderPlan, frames: usize) -> Vec<f32> {
    let mut engine = Engine::new(plan, OutputMode::Export).expect("plan");
    let mut output = vec![0.0f32; frames * 2];

    engine.process(&mut output);

    output
}

fn channel_rms(output: &[f32], from: usize, to: usize, channel: usize) -> f32 {
    let mut sum = 0.0f64;
    let mut count = 0usize;

    for frame in from..to.min(output.len() / 2) {
        let sample = output[frame * 2 + channel] as f64;

        sum += sample * sample;
        count += 1;
    }

    if count == 0 {
        return 0.0;
    }

    (sum / count as f64).sqrt() as f32
}

fn peak(output: &[f32]) -> f32 {
    output
        .iter()
        .fold(0.0f32, |peak, sample| peak.max(sample.abs()))
}

fn correlation(output: &[f32], from: usize, to: usize) -> f32 {
    let mut cross = 0.0f64;
    let mut left = 0.0f64;
    let mut right = 0.0f64;

    for frame in from..to {
        let l = output[frame * 2] as f64;
        let r = output[frame * 2 + 1] as f64;

        cross += l * r;
        left += l * l;
        right += r * r;
    }

    if left <= 0.0 || right <= 0.0 {
        return 1.0;
    }

    (cross / (left * right).sqrt()) as f32
}

fn reverb(space: fx::ReverbSpace, room: f32, mix: f32) -> InsertPlan {
    InsertPlan {
        kind: fx::REVERB.into(),
        params: params(&fx::ReverbParams {
            space,
            room,
            mix,
            predelay_frames: 0,
            ..fx::ReverbParams::default()
        }),
    }
}

#[test]
fn fdn_reverb_creates_a_decaying_stereo_tail() {
    let plan = burst_plan(
        vec![reverb(fx::ReverbSpace::Fdn, 0.5, 0.5)],
        2 * FRAMES,
        0,
        4_800,
    );
    let output = render(&plan, 2 * FRAMES as usize);
    let early = channel_rms(&output, 12_000, 24_000, 0);
    let late = channel_rms(&output, 72_000, 96_000, 0);
    let correlation = correlation(&output, 12_000, 72_000);

    println!("[nodaw] fdn tail: early {early:.4}, late {late:.4}, correlation {correlation:.3}");

    assert!(early > 1.0e-4, "FDN tail is silent: {early}");
    assert!(late < early, "FDN tail does not decay: {early} -> {late}");
    assert!(output.iter().all(|sample| sample.is_finite()));
    assert!(correlation.abs() < 0.95, "FDN tail is mono: {correlation}");
}

#[test]
fn fdn_reverb_is_block_size_invariant() {
    let plan = burst_plan(
        vec![reverb(fx::ReverbSpace::Fdn, 0.5, 0.4)],
        4 * FRAMES,
        0,
        9_600,
    );
    let reference = checksum(&render_block_plan(&plan, 4 * FRAMES as usize, &[512]));

    for blocks in [&[][..], &[1, 33, 1024, 7][..]] {
        assert_eq!(
            checksum(&render_block_plan(&plan, 4 * FRAMES as usize, blocks)),
            reference,
            "block plan {blocks:?} diverged"
        );
    }
}

#[test]
fn fdn_reverb_has_no_denormal_tail() {
    let plan = burst_plan(
        vec![reverb(fx::ReverbSpace::Fdn, 0.0, 0.8)],
        6 * FRAMES,
        0,
        4_800,
    );
    let output = render(&plan, 6 * FRAMES as usize);
    let tail = peak(&output[(6 * FRAMES as usize - 48_000) * 2..]);

    assert!(output.iter().all(|sample| sample.is_finite()));
    assert!(tail < 1.0e-6, "FDN tail did not decay: {tail}");
}

#[test]
fn sidechain_source_ducks_the_target() {
    let plan = |sidechain: Option<&str>| {
        let compressor = InsertPlan {
            kind: fx::COMPRESSOR.into(),
            params: params(&fx::CompressorParams {
                threshold_db: -24.0,
                ratio: 8.0,
                attack_ms: 1.0,
                release_ms: 80.0,
                knee_db: 3.0,
                makeup_db: 0.0,
                mix: 1.0,
                sidechain: sidechain.map(str::to_owned),
                metered: None,
            }),
        };
        let kick = tone_track("kick", 1.0, Vec::new());
        let bass = tone_track("bass", -1.0, vec![compressor]);
        let mut events = vec![note_on("bass", 0, 100)];

        for step in 0..4u64 {
            let at = step * 12_000;

            events.push(note_on("kick", at, step + 1));
            events.push(note_off("kick", at + 2_400, step + 1));
        }

        events.sort_by_key(|event| event.frame);

        base_plan(vec![bass, kick], events, FRAMES)
    };
    let measure = |sidechain: Option<&str>| {
        let output = render(&plan(sidechain), FRAMES as usize);
        let burst = channel_rms(&output, 1_000, 2_400, 0);
        let gap = channel_rms(&output, 6_000, 11_000, 0);

        burst / gap.max(1.0e-9)
    };
    let ducked = measure(Some("kick"));
    let control = measure(None);

    println!("[nodaw] sidechain ducking: burst/gap {ducked:.3} (control {control:.3})");

    assert!(ducked < 0.7, "sidechain did not duck: ratio {ducked:.3}");
    assert!(
        control > 0.85,
        "self-detector control moved: ratio {control:.3}"
    );
}

#[test]
fn sidechain_bus_source_ducks_the_target() {
    let mut plan = base_plan(
        vec![
            tone_track("bass", -1.0, Vec::new()),
            tone_track("kick", 1.0, Vec::new()),
        ],
        Vec::new(),
        FRAMES,
    );

    plan.buses = vec![BusPlan {
        id: "drums".into(),
        gain_db: 0.0,
        pan: 0.0,
        mute: false,
        output: "master".into(),
        inserts: Vec::new(),
    }];
    plan.tracks[1].bus = "drums".into();
    plan.tracks[0].inserts = vec![InsertPlan {
        kind: fx::COMPRESSOR.into(),
        params: params(&fx::CompressorParams {
            threshold_db: -24.0,
            ratio: 8.0,
            attack_ms: 1.0,
            release_ms: 200.0,
            knee_db: 3.0,
            makeup_db: 0.0,
            mix: 1.0,
            sidechain: Some("drums".into()),
            metered: None,
        }),
    }];
    plan.events = vec![note_on("bass", 0, 100)];

    for step in 0..4u64 {
        let at = step * 12_000;

        plan.events.push(note_on("kick", at, step + 1));
        plan.events.push(note_off("kick", at + 2_400, step + 1));
    }

    plan.events.sort_by_key(|event| event.frame);

    let output = render(&plan, FRAMES as usize);
    let burst = channel_rms(&output, 1_000, 2_400, 0);
    let gap = channel_rms(&output, 6_000, 11_000, 0);
    let ratio = burst / gap.max(1.0e-9);

    println!("[nodaw] sidechain bus source: burst/gap {ratio:.3}");

    assert!(ratio < 0.7, "bus sidechain did not duck: ratio {ratio:.3}");
}

#[test]
fn sidechain_routing_errors_are_plan_errors() {
    let compressor = |source: Option<&str>| InsertPlan {
        kind: fx::COMPRESSOR.into(),
        params: params(&fx::CompressorParams {
            threshold_db: -20.0,
            ratio: 4.0,
            attack_ms: 5.0,
            release_ms: 100.0,
            knee_db: 3.0,
            makeup_db: 0.0,
            mix: 1.0,
            sidechain: source.map(str::to_owned),
            metered: None,
        }),
    };

    let unknown = base_plan(
        vec![tone_track("bass", 0.0, vec![compressor(Some("ghost"))])],
        vec![note_on("bass", 0, 1)],
        FRAMES,
    );
    let Err(error) = Engine::new(&unknown, OutputMode::Export) else {
        panic!("unknown sidechain accepted");
    };
    let message = error.to_string();

    assert!(message.contains("unknown sidechain source"), "{message}");

    let mut self_plan = base_plan(
        vec![tone_track("bass", 0.0, vec![compressor(Some("bass"))])],
        vec![note_on("bass", 0, 1)],
        FRAMES,
    );
    self_plan.tracks[0].inserts = vec![compressor(Some("bass"))];
    let Err(error) = Engine::new(&self_plan, OutputMode::Export) else {
        panic!("self sidechain accepted");
    };
    let message = error.to_string();

    assert!(message.contains("cannot sidechain itself"), "{message}");

    let mut cycle = base_plan(
        vec![
            tone_track("a", 0.0, vec![compressor(Some("b"))]),
            tone_track("b", 0.0, vec![compressor(Some("a"))]),
        ],
        vec![note_on("a", 0, 1), note_on("b", 0, 2)],
        FRAMES,
    );
    cycle.tracks[0].inserts = vec![compressor(Some("b"))];
    cycle.tracks[1].inserts = vec![compressor(Some("a"))];
    let Err(error) = Engine::new(&cycle, OutputMode::Export) else {
        panic!("cyclic sidechain accepted");
    };
    let message = error.to_string();

    assert!(message.contains("acyclic"), "{message}");
}

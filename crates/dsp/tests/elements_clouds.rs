#![cfg(feature = "native-fx")]

use nodaw_dsp::elements::{elements_plan, ElementsParams};
use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::fx::granular::GRANULAR_LATENCY_FRAMES;
use nodaw_dsp::fx::{GranularParams, GRANULAR};
use nodaw_dsp::plan::*;
use nodaw_dsp::testing::{checksum, render_block_plan};

const RATE: u32 = 48_000;

fn event(frame: u64, kind: PlanEventKind) -> PlanEvent {
    PlanEvent { frame, kind }
}

fn note_on(frame: u64, id: u64, pitch: u8, velocity: u8) -> PlanEvent {
    event(
        frame,
        PlanEventKind::NoteOn {
            track: "voice".into(),
            id,
            pitch,
            velocity,
            articulation: None,
            glide: false,
        },
    )
}

fn legato_on(frame: u64, id: u64, pitch: u8) -> PlanEvent {
    event(
        frame,
        PlanEventKind::NoteOn {
            track: "voice".into(),
            id,
            pitch,
            velocity: 100,
            articulation: Some(Articulation::Legato),
            glide: false,
        },
    )
}

fn note_off(frame: u64, id: u64, pitch: u8) -> PlanEvent {
    event(
        frame,
        PlanEventKind::NoteOff {
            track: "voice".into(),
            id,
            pitch,
        },
    )
}

fn control(frame: u64, controller: u8, value: u8) -> PlanEvent {
    event(
        frame,
        PlanEventKind::Control {
            track: "voice".into(),
            controller,
            value,
        },
    )
}

fn plan(
    instrument: InstrumentPlan,
    inserts: Vec<InsertPlan>,
    events: Vec<PlanEvent>,
) -> RenderPlan {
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
            instrument,
            gain_db: 0.0,
            pan: 0.0,
            mute: false,
            solo: false,
            bus: "master".into(),
            sends: Vec::new(),
            inserts,
        }],
        buses: Vec::new(),
        master: MasterPlan {
            gain_db: 0.0,
            inserts: Vec::new(),
        },
        events,
        automation: Vec::new(),
        dependencies: Vec::new(),
        hash: "elements-clouds".into(),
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

fn rms(channel: &[f32]) -> f64 {
    (channel
        .iter()
        .map(|sample| f64::from(*sample).powi(2))
        .sum::<f64>()
        / channel.len().max(1) as f64)
        .sqrt()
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

fn exciters() -> [(&'static str, ElementsParams); 3] {
    let resonator = ElementsParams {
        geometry: 0.25,
        brightness: 0.5,
        damping: 0.7,
        position: 0.3,
        space: 0.0,
        ..ElementsParams::default()
    };

    [
        (
            "bow",
            ElementsParams {
                bow: 0.8,
                strike: 0.0,
                contour: 0.5,
                ..resonator
            },
        ),
        (
            "blow",
            ElementsParams {
                blow: 0.8,
                blow_flow: 0.3,
                strike: 0.0,
                contour: 0.5,
                ..resonator
            },
        ),
        (
            "strike",
            ElementsParams {
                strike: 0.8,
                contour: 0.0,
                ..resonator
            },
        ),
    ]
}

#[test]
fn bowed_and_struck_voices_sound_at_the_note_from_a2_to_a6() {
    let mut off = Vec::new();

    for (name, params) in exciters().into_iter().filter(|(name, _)| *name != "blow") {
        for (pitch, hertz) in [
            (45u8, 110.0),
            (57, 220.0),
            (69, 440.0),
            (81, 880.0),
            (93, 1_760.0),
        ] {
            let samples = render(
                &plan(
                    elements_plan(params, 0.0),
                    Vec::new(),
                    vec![note_on(0, 1, pitch, 100)],
                ),
                RATE as usize,
            );
            let error = cents_error(&mono(&samples, 9_600..36_000), hertz);

            if error.abs() > 15.0 {
                off.push(format!("{name} note {pitch}: {error:+.1} cents"));
            }
        }
    }

    assert!(off.is_empty(), "off pitch:\n{}", off.join("\n"));
}

#[test]
fn velocity_and_expression_shape_the_voice() {
    let [(_, bowed), _, (_, struck)] = exciters();
    let soft = render(
        &plan(
            elements_plan(struck, 0.0),
            Vec::new(),
            vec![note_on(0, 1, 60, 30)],
        ),
        24_000,
    );
    let hard = render(
        &plan(
            elements_plan(struck, 0.0),
            Vec::new(),
            vec![note_on(0, 1, 60, 127)],
        ),
        24_000,
    );
    let quiet = render(
        &plan(
            elements_plan(bowed, 0.0),
            Vec::new(),
            vec![control(0, 11, 30), note_on(0, 1, 60, 100)],
        ),
        48_000,
    );
    let loud = render(
        &plan(
            elements_plan(bowed, 0.0),
            Vec::new(),
            vec![control(0, 11, 127), note_on(0, 1, 60, 100)],
        ),
        48_000,
    );

    assert!(
        rms(&mono(&hard, 0..24_000)) > rms(&mono(&soft, 0..24_000)) * 1.5,
        "velocity must strike harder"
    );
    assert!(
        rms(&mono(&loud, 24_000..48_000)) > rms(&mono(&quiet, 24_000..48_000)) * 2.0,
        "expression must drive the bow"
    );
}

#[test]
fn a_legato_note_moves_the_pitch_without_releasing_the_bow() {
    let [(_, bowed), _, _] = exciters();
    let events = vec![
        note_on(0, 1, 57, 100),
        legato_on(24_000, 2, 64),
        note_off(24_100, 1, 57),
        note_off(48_000, 2, 64),
    ];
    let samples = render(&plan(elements_plan(bowed, 0.0), Vec::new(), events), 48_000);
    let tail = mono(&samples, 36_000..48_000);
    let around_change = rms(&mono(&samples, 23_000..26_000));

    assert!(
        cents_error(&tail, 329.63).abs() <= 15.0,
        "the legato note must sound"
    );
    assert!(
        around_change > rms(&mono(&samples, 12_000..20_000)) * 0.5,
        "the bow must not stop at the change"
    );
}

#[test]
fn the_voice_reports_its_resampler_latency_and_renders_block_size_invariant() {
    let events = vec![
        note_on(0, 1, 48, 100),
        note_on(3_000, 2, 55, 80),
        control(5_000, 1, 90),
        note_off(20_000, 1, 48),
    ];
    let plan = plan(
        elements_plan(
            ElementsParams {
                voices: 3,
                ..exciters()[0].1
            },
            0.0,
        ),
        Vec::new(),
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

    let threads: Vec<u64> = std::thread::scope(|scope| {
        let handles: Vec<_> = (0..4)
            .map(|_| scope.spawn(|| checksum(&render_block_plan(&plan, 32_000, &[512]))))
            .collect();

        handles
            .into_iter()
            .map(|handle| handle.join().expect("thread"))
            .collect()
    });

    assert!(
        threads.iter().all(|sum| *sum == whole),
        "the noise streams must not depend on the thread"
    );
    assert_eq!(
        Engine::new(&plan, OutputMode::Export)
            .expect("engine")
            .track_latency_frames(),
        36
    );
}

fn granular(params: GranularParams) -> InsertPlan {
    InsertPlan {
        kind: GRANULAR.into(),
        params: serde_json::to_value(params).expect("params"),
    }
}

fn tone_plan(params: GranularParams) -> RenderPlan {
    let source = ElementsParams {
        bow: 0.7,
        strike: 0.0,
        contour: 0.5,
        space: 0.0,
        ..ElementsParams::default()
    };

    plan(
        elements_plan(source, 0.0),
        vec![granular(params)],
        vec![note_on(0, 1, 57, 100), note_on(0, 2, 64, 100)],
    )
}

#[test]
fn the_granular_effect_is_deterministic_across_blocks_threads_and_reset() {
    let plan = tone_plan(GranularParams {
        mix: 1.0,
        density: 0.8,
        feedback: 0.4,
        ..GranularParams::default()
    });
    let whole = checksum(&render_block_plan(&plan, 48_000, &[48_000]));

    for blocks in [&[1usize, 13, 256][..], &[47, 49], &[1_024]] {
        assert_eq!(
            checksum(&render_block_plan(&plan, 48_000, blocks)),
            whole,
            "blocks {blocks:?}"
        );
    }

    let threads: Vec<u64> = std::thread::scope(|scope| {
        let handles: Vec<_> = (0..4)
            .map(|_| scope.spawn(|| checksum(&render_block_plan(&plan, 48_000, &[512]))))
            .collect();

        handles
            .into_iter()
            .map(|handle| handle.join().expect("thread"))
            .collect()
    });

    assert!(
        threads.iter().all(|sum| *sum == whole),
        "grain randomness must not depend on the thread"
    );

    let mut engine = Engine::new(&plan, OutputMode::Export).expect("engine");
    let mut first = vec![0.0f32; 9_600 * 2];
    let mut again = vec![0.0f32; 9_600 * 2];
    // SAFETY: plain counter reads.
    let before = unsafe { fx_sys::nodaw_fx_guarded_allocations() };

    engine.process(&mut first);
    engine.seek(0);
    engine.process(&mut again);

    assert_eq!(
        unsafe { fx_sys::nodaw_fx_guarded_allocations() },
        before,
        "the voice or the processor allocated"
    );
    assert_eq!(
        checksum(&first),
        checksum(&again),
        "a reset must restart the processor exactly"
    );
    let late = render(&plan, 96_000);

    assert!(
        rms(&mono(&late, 72_000..96_000)) > 1.0e-3,
        "the wet texture is silent"
    );
}

#[test]
fn a_dry_granular_insert_only_delays_the_track_by_its_reported_latency() {
    let dry = tone_plan(GranularParams {
        mix: 0.0,
        ..GranularParams::default()
    });
    let bypassed = {
        let mut plan = dry.clone();

        plan.tracks[0].inserts.clear();
        plan
    };
    let through = render(&dry, 24_000);
    let direct = render(&bypassed, 24_000);
    let latency = GRANULAR_LATENCY_FRAMES as usize;

    assert_eq!(latency, 120);

    let error: Vec<f32> = mono(&through, 4_800 + latency..20_000 + latency)
        .iter()
        .zip(mono(&direct, 4_800..20_000))
        .map(|(left, right)| left - right)
        .collect();

    assert!(
        rms(&error) < rms(&mono(&direct, 4_800..20_000)) * 0.05,
        "the dry path must match the direct render: error {}",
        rms(&error)
    );
}

#[derive(serde::Deserialize)]
struct PresetFixture {
    presets: Vec<PresetEntry>,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct PresetEntry {
    id: String,
    plan: RenderPlan,
    #[serde(default)]
    playable_range: Option<[u8; 2]>,
}

#[test]
fn elements_presets_hold_the_score_pitch() {
    let fixture: PresetFixture = serde_json::from_str(include_str!(
        "../../../tests/Application/Audio/Config/preset-plans.fixture.json"
    ))
    .expect("fixture");
    let mut off = Vec::new();

    for entry in fixture
        .presets
        .iter()
        .filter(|entry| entry.id.starts_with("elements/"))
    {
        let instrument = entry.plan.tracks[0].instrument.clone();
        let [low, high] = entry.playable_range.unwrap_or([0, 127]);
        let pitches = [(45u8, 110.0), (57, 220.0), (69, 440.0), (81, 880.0)]
            .into_iter()
            .filter(|(pitch, _)| (low..=high).contains(pitch));

        for (pitch, hertz) in pitches {
            let samples = render(
                &plan(
                    instrument.clone(),
                    Vec::new(),
                    vec![note_on(0, 1, pitch, 100)],
                ),
                RATE as usize,
            );
            let error = cents_error(&mono(&samples, 9_600..36_000), hertz);

            if error.abs() > 15.0 {
                off.push(format!("{} note {pitch}: {error:+.1} cents", entry.id));
            }
        }
    }

    assert!(off.is_empty(), "off pitch:\n{}", off.join("\n"));
}

#[test]
fn the_texture_blend_lifts_the_track_by_the_compensated_amount() {
    let blended = GranularParams {
        position: 0.45,
        size: 0.6,
        density: 0.7,
        texture: 0.65,
        spread: 0.8,
        feedback: 0.35,
        reverb: 0.35,
        mix: 0.5,
        ..GranularParams::default()
    };
    let dry = render(
        &tone_plan(GranularParams {
            mix: 0.0,
            ..blended
        }),
        144_000,
    );
    let wet = render(&tone_plan(blended), 144_000);
    let change_db =
        20.0 * (rms(&mono(&wet, 72_000..144_000)) / rms(&mono(&dry, 72_000..144_000))).log10();

    assert!(
        (change_db - 3.0).abs() <= 1.0,
        "texture changed the level by {change_db:+.1} dB"
    );
}

#[test]
fn an_export_keeps_the_granular_tail_and_trims_its_latency() {
    use nodaw_dsp::offline::{OfflineRenderOptions, OfflineRenderer};

    let struck = ElementsParams {
        strike: 0.9,
        contour: 0.0,
        space: 0.0,
        ..ElementsParams::default()
    };
    let mut short = plan(
        elements_plan(struck, 0.0),
        vec![granular(GranularParams {
            mix: 0.6,
            feedback: 0.6,
            reverb: 0.6,
            ..GranularParams::default()
        })],
        vec![note_on(0, 1, 60, 110)],
    );

    short.duration_frames = 24_000;

    let mut renderer =
        OfflineRenderer::new(&short, OfflineRenderOptions::default()).expect("renderer");
    let audio = renderer
        .render(&std::sync::atomic::AtomicBool::new(false), &mut |_, _| {})
        .expect("render");
    let frames = audio.len() / 2;
    let onset = audio
        .chunks(2)
        .position(|frame| frame[0].abs() + frame[1].abs() > 1.0e-3)
        .expect("audible");

    assert!(
        frames > 24_000 + 4_800,
        "the tail was cut at the timeline ({frames} frames)"
    );
    assert!(
        onset < 64,
        "the effect latency was not trimmed (onset at frame {onset})"
    );
}

#[test]
fn a_reused_voice_strikes_the_new_note() {
    let plucked = ElementsParams {
        strike: 0.85,
        strike_mallet: 0.6,
        strike_timbre: 0.3,
        contour: 0.0,
        damping: 0.8,
        space: 0.0,
        voices: 1,
        ..ElementsParams::default()
    };
    let render_events = |events: Vec<PlanEvent>| {
        render(
            &plan(elements_plan(plucked, 0.0), Vec::new(), events),
            72_000,
        )
    };
    let single = render_events(vec![note_on(0, 1, 60, 100)]);
    let window = 48_000..52_800;
    let control_energy = rms(&mono(&single, window.clone()));

    for (name, events) in [
        (
            "full pool",
            vec![note_on(0, 1, 60, 100), note_on(48_000, 2, 60, 100)],
        ),
        (
            "release and note in one frame",
            vec![
                note_on(0, 1, 60, 100),
                note_off(48_000, 1, 60),
                note_on(48_000, 2, 60, 100),
            ],
        ),
        (
            "under the pedal",
            vec![
                control(0, 64, 127),
                note_on(0, 1, 60, 100),
                note_off(24_000, 1, 60),
                note_on(48_000, 2, 60, 100),
            ],
        ),
    ] {
        let restruck = rms(&mono(&render_events(events), window.clone()));

        assert!(
            restruck > control_energy * 2.0,
            "{name}: the new note did not strike ({restruck:.4} vs {control_energy:.4})"
        );
    }
}

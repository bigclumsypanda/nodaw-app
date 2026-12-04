use nodaw_dsp::analysis::spectrum;
use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::plan::*;
use nodaw_dsp::safety::SAFETY_CEILING;
use nodaw_dsp::testing::{checksum, render_block_plan};
use nodaw_dsp::zzfx::{zzfx_plan, ZzfxParams, DEFAULT_ZZFX};

const SAMPLE_RATE: f32 = 48_000.0;
const RENDER_FRAMES: usize = 96_000;

const COIN: [f32; 20] = [
    1.0, 0.05, 660.0, 0.005, 0.05, 0.15, 0.0, 1.5, 0.0, 0.0, 400.0, 0.05, 0.0, 0.0, 0.0, 0.0, 0.0,
    1.0, 0.05, 0.0,
];
const LASER: [f32; 20] = [
    1.0, 0.0, 1_200.0, 0.0, 0.0, 0.25, 2.0, 1.0, -30.0, -10.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0,
    1.0, 0.0, 0.0,
];
const EXPLOSION: [f32; 20] = [
    4.0, 0.3, 70.0, 0.0, 0.15, 0.8, 4.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.8, 0.0, 8.0, 0.1, 0.7,
    0.3, 0.0,
];
const JUMP: [f32; 20] = [
    1.0, 0.05, 180.0, 0.01, 0.08, 0.2, 1.0, 1.5, 12.0, 4.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0,
    0.05, 0.0,
];

fn sfx_plan(params: ZzfxParams, events: Vec<PlanEvent>) -> RenderPlan {
    RenderPlan {
        version: PLAN_VERSION,
        engine: "test".into(),
        gen: 1,
        sample_rate: INTERNAL_SAMPLE_RATE,
        duration_frames: RENDER_FRAMES as u64,
        tempo_map: TempoMap {
            bpm: 120.0,
            changes: Vec::new(),
            meters: None,
        },
        tracks: vec![TrackPlan {
            id: "sfx".into(),
            instrument: zzfx_plan(params, 0.0),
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
        hash: "zzfx-test".into(),
    }
}

fn note_on(frame: u64) -> PlanEvent {
    PlanEvent {
        frame,
        kind: PlanEventKind::NoteOn {
            track: "sfx".into(),
            id: 1,
            pitch: 60,
            velocity: 100,
            articulation: None,
            glide: false,
        },
    }
}

fn note_off(frame: u64) -> PlanEvent {
    PlanEvent {
        frame,
        kind: PlanEventKind::NoteOff {
            track: "sfx".into(),
            id: 1,
            pitch: 60,
        },
    }
}

fn render(params: ZzfxParams) -> Vec<f32> {
    let plan = sfx_plan(params, vec![note_on(0)]);
    let mut engine = Engine::new(&plan, OutputMode::Export).expect("zzfx plan");
    let mut output = vec![0.0f32; RENDER_FRAMES * 2];

    engine.process(&mut output);

    output
}

fn db(value: f32) -> f32 {
    20.0 * value.max(1.0e-9).log10()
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
fn curated_sounds_render_finite_non_silent_and_distinct() {
    let cases = [
        ("coin", COIN),
        ("laser", LASER),
        ("explosion", EXPLOSION),
        ("jump", JUMP),
    ];
    let mut metrics: Vec<(&str, f32, [f32; 3])> = Vec::new();

    for (name, values) in cases {
        let params = ZzfxParams::from_array(&values);
        params
            .validate()
            .unwrap_or_else(|error| panic!("{name}: {error}"));

        let output = render(params);
        let peak = peak(&output);
        let level = db(rms(&output));
        let bands = spectrum::band_energies(&output, SAMPLE_RATE);

        assert!(
            output.iter().all(|sample| sample.is_finite()),
            "{name} produced non-finite samples"
        );
        assert!(peak > 1.0e-3, "{name} rendered silence");
        assert!(
            peak <= SAFETY_CEILING + 1.0e-4,
            "{name} peak {peak:.4} breached the safety ceiling {SAFETY_CEILING:.4}"
        );

        println!(
            "[zzfx] {name:<9} peak {peak:>6.3}  rms {level:>6.1} dB  bands [{:>6.1} {:>6.1} {:>6.1}]",
            bands[0], bands[1], bands[2]
        );
        metrics.push((name, level, bands));
    }

    let mut failures = Vec::new();

    for left in 0..metrics.len() {
        for right in (left + 1)..metrics.len() {
            let level = (metrics[left].1 - metrics[right].1).abs();
            let band = (0..3)
                .map(|index| (metrics[left].2[index] - metrics[right].2[index]).abs())
                .fold(0.0f32, f32::max);

            if level < 0.5 && band < 1.0 {
                failures.push(format!(
                    "{} and {} are too similar (level {level:.2} dB, band {band:.2} dB)",
                    metrics[left].0, metrics[right].0
                ));
            }
        }
    }

    assert!(
        failures.is_empty(),
        "curated zzfx sounds are not distinct:\n{}",
        failures.join("\n")
    );
}

#[test]
fn loud_sounds_stay_under_the_safety_ceiling() {
    let mut params = ZzfxParams::from_array(&EXPLOSION);
    params.volume = 5.0;

    let output = render(params);

    assert!(output.iter().all(|sample| sample.is_finite()));
    assert!(peak(&output) <= SAFETY_CEILING + 1.0e-4);
}

#[test]
fn array_seam_round_trips_and_defaults_fill() {
    for values in [COIN, LASER, EXPLOSION, JUMP, DEFAULT_ZZFX] {
        let params = ZzfxParams::from_array(&values);

        assert_eq!(params.to_array(), values);
    }

    let partial: ZzfxParams =
        serde_json::from_str(r#"{"frequency": 440.0}"#).expect("partial params");
    assert_eq!(
        partial,
        ZzfxParams {
            frequency: 440.0,
            ..ZzfxParams::default()
        }
    );

    let unknown: Result<ZzfxParams, _> = serde_json::from_str(r#"{"wobble": 1.0}"#);
    assert!(unknown.is_err(), "unknown fields must be rejected");
}

#[test]
fn validation_errors_name_the_field_and_range() {
    let cases = [
        (
            ZzfxParams {
                frequency: 10.0,
                ..ZzfxParams::default()
            },
            "zzfx frequency must be within 20..20000",
        ),
        (
            ZzfxParams {
                shape: 1.5,
                ..ZzfxParams::default()
            },
            "zzfx shape must be within 0..4",
        ),
        (
            ZzfxParams {
                volume: f32::NAN,
                ..ZzfxParams::default()
            },
            "zzfx volume must be within 0..5",
        ),
        (
            ZzfxParams {
                delay: 11.0,
                ..ZzfxParams::default()
            },
            "zzfx delay must be within 0..10",
        ),
        (
            ZzfxParams {
                bit_crush: -1.0,
                ..ZzfxParams::default()
            },
            "zzfx bitCrush must be within 0..32",
        ),
    ];

    for (params, expected) in cases {
        assert_eq!(params.validate().unwrap_err(), expected);
    }

    let plan = sfx_plan(
        ZzfxParams {
            frequency: 10.0,
            ..ZzfxParams::default()
        },
        Vec::new(),
    );
    let Err(error) = Engine::new(&plan, OutputMode::Export) else {
        panic!("frequency 10 Hz must be rejected");
    };

    assert!(
        error
            .to_string()
            .contains("zzfx frequency must be within 20..20000"),
        "{error}"
    );
}

#[test]
fn renders_are_bit_identical_across_runs_and_block_splits() {
    let plan = sfx_plan(
        ZzfxParams::from_array(&COIN),
        vec![note_on(0), note_on(9_600)],
    );

    let first = render_block_plan(&plan, RENDER_FRAMES, &[256]);
    let second = render_block_plan(&plan, RENDER_FRAMES, &[256]);
    let jittered = render_block_plan(&plan, RENDER_FRAMES, &[1, 64, 1_000, 7, 333]);

    assert_eq!(
        checksum(&first),
        checksum(&second),
        "same plan, same blocks"
    );
    assert_eq!(
        checksum(&first),
        checksum(&jittered),
        "same plan, different block splits"
    );
}

#[test]
fn note_off_is_ignored_and_the_tail_goes_silent() {
    let params = ZzfxParams::from_array(&COIN);
    let with_off = sfx_plan(params, vec![note_on(0), note_off(2_400)]);
    let without_off = sfx_plan(params, vec![note_on(0)]);

    assert_eq!(
        checksum(&render_block_plan(&with_off, RENDER_FRAMES, &[512])),
        checksum(&render_block_plan(&without_off, RENDER_FRAMES, &[512])),
        "note off must not change a one-shot"
    );

    let output = render(params);
    let tail = peak(&output[48_000 * 2..]);

    assert!(
        tail < 1.0e-6,
        "one-shot kept sounding after its envelope (tail peak {tail})"
    );
}

#[test]
fn long_settings_are_capped_at_five_seconds() {
    let params = ZzfxParams {
        attack: 10.0,
        sustain: 10.0,
        release: 10.0,
        ..ZzfxParams::default()
    };
    let plan = sfx_plan(params, vec![note_on(0)]);
    let frames = 6 * 48_000;
    let output = render_block_plan(&plan, frames, &[512]);

    let inside = peak(&output[..5 * 48_000 * 2]);
    let after = peak(&output[5 * 48_000 * 2..]);

    assert!(
        inside > 1.0e-3,
        "capped one-shot rendered silence inside the cap"
    );
    assert!(
        after < inside * 0.1,
        "capped one-shot kept sounding after five seconds (tail {after} vs {inside})"
    );
}

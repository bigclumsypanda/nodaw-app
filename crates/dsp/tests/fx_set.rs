use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::fx;
use nodaw_dsp::instruments::{
    test_instrument_plan, EnvelopeParams, FilterKind, FilterParams, TEST_SINE,
};
use nodaw_dsp::plan::*;
use nodaw_dsp::testing::{checksum, render_block_plan};
use nodaw_dsp::traits::EffectFactory;

const RATE: f32 = 48_000.0;
const TONE_PITCH: u8 = 69;
const FRAMES: u64 = 48_000;

fn params<T: serde::Serialize>(value: &T) -> serde_json::Value {
    serde_json::to_value(value).expect("params")
}

fn note_on(frame: u64, id: u64, pitch: u8) -> PlanEvent {
    PlanEvent {
        frame,
        kind: PlanEventKind::NoteOn {
            track: "tone".into(),
            id,
            pitch,
            velocity: 100,
            articulation: None,
            glide: false,
        },
    }
}

fn note_off(frame: u64, id: u64, pitch: u8) -> PlanEvent {
    PlanEvent {
        frame,
        kind: PlanEventKind::NoteOff {
            track: "tone".into(),
            id,
            pitch,
        },
    }
}

fn base_plan(
    inserts: Vec<InsertPlan>,
    duration_frames: u64,
    events: Vec<PlanEvent>,
    envelope: EnvelopeParams,
) -> RenderPlan {
    RenderPlan {
        version: PLAN_VERSION,
        engine: "fx-set".into(),
        gen: 1,
        sample_rate: INTERNAL_SAMPLE_RATE,
        duration_frames,
        tempo_map: TempoMap {
            bpm: 120.0,
            changes: Vec::new(),
            meters: None,
        },
        tracks: vec![TrackPlan {
            id: "tone".into(),
            instrument: test_instrument_plan(
                TEST_SINE,
                -6.0,
                envelope,
                FilterParams {
                    kind: FilterKind::None,
                    cutoff_hz: 10_000.0,
                    resonance: 0.7,
                },
            ),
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
        hash: "fx-set".into(),
    }
}

fn envelope(attack_s: f32, decay_s: f32, sustain: f32, release_s: f32) -> EnvelopeParams {
    EnvelopeParams {
        attack_s,
        decay_s,
        sustain,
        release_s,
    }
}

fn steady_plan(inserts: Vec<InsertPlan>, frames: u64) -> RenderPlan {
    base_plan(
        inserts,
        frames,
        vec![
            note_on(0, 1, TONE_PITCH),
            note_off(frames - 480, 1, TONE_PITCH),
        ],
        envelope(0.005, 0.0, 1.0, 0.05),
    )
}

fn burst_plan(inserts: Vec<InsertPlan>, frames: u64, on: u64, off: u64) -> RenderPlan {
    base_plan(
        inserts,
        frames,
        vec![note_on(on, 1, TONE_PITCH), note_off(off, 1, TONE_PITCH)],
        envelope(0.005, 0.0, 1.0, 0.05),
    )
}

fn pluck_plan(inserts: Vec<InsertPlan>, frames: u64, off: u64) -> RenderPlan {
    base_plan(
        inserts,
        frames,
        vec![note_on(0, 1, TONE_PITCH), note_off(off, 1, TONE_PITCH)],
        envelope(0.002, 0.25, 0.3, 0.15),
    )
}

fn render(plan: &RenderPlan, frames: usize) -> Vec<f32> {
    let mut engine = Engine::new(plan, OutputMode::Export).expect("plan");
    let mut output = vec![0.0f32; frames * 2];

    engine.process(&mut output);

    output
}

fn rms(output: &[f32], from: usize, to: usize) -> f32 {
    channel_rms(output, from, to, 0).max(channel_rms(output, from, to, 1))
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

fn tone_power(output: &[f32], from: usize, to: usize, hz: f32) -> f64 {
    let omega = core::f64::consts::TAU * hz as f64 / RATE as f64;
    let coeff = 2.0 * omega.cos();
    let (mut s1, mut s2) = (0.0f64, 0.0f64);

    for frame in from..to {
        let sample = output[frame * 2] as f64;
        let s0 = sample + coeff * s1 - s2;

        s2 = s1;
        s1 = s0;
    }

    s1 * s1 + s2 * s2 - coeff * s1 * s2
}

fn db(power: f64) -> f64 {
    10.0 * (power.max(1.0e-30)).log10()
}

fn peak(output: &[f32]) -> f32 {
    output
        .iter()
        .fold(0.0f32, |peak, sample| peak.max(sample.abs()))
}

#[test]
fn saturation_is_transparent_at_zero_drive() {
    let dry = render(&steady_plan(Vec::new(), FRAMES), FRAMES as usize);
    let wet = render(
        &steady_plan(
            vec![InsertPlan {
                kind: fx::SATURATION.into(),
                params: params(&fx::SaturationParams {
                    drive_db: 0.0,
                    tone: 0.0,
                    mix: 1.0,
                }),
            }],
            FRAMES,
        ),
        FRAMES as usize,
    );

    assert_eq!(dry, wet, "drive 0 / tone 0 must be bit-transparent");
}

#[test]
fn saturation_adds_odd_harmonics_and_stays_bounded() {
    let output = render(
        &steady_plan(
            vec![InsertPlan {
                kind: fx::SATURATION.into(),
                params: params(&fx::SaturationParams {
                    drive_db: 18.0,
                    tone: 0.0,
                    mix: 1.0,
                }),
            }],
            FRAMES,
        ),
        FRAMES as usize,
    );
    let (from, to) = (24_000usize, 48_000usize);
    let fundamental = tone_power(&output, from, to, 440.0);
    let second = tone_power(&output, from, to, 880.0);
    let third = tone_power(&output, from, to, 1_320.0);

    println!(
        "[nodaw] saturation 18 dB: 2nd {:>6.1} dB, 3rd {:>6.1} dB (rel. fundamental)",
        db(second) - db(fundamental),
        db(third) - db(fundamental)
    );

    assert!(
        db(third) - db(fundamental) > -30.0,
        "no third harmonic: {:.1} dB",
        db(third) - db(fundamental)
    );
    assert!(
        db(second) - db(fundamental) < -80.0,
        "even harmonic appeared: {:.1} dB",
        db(second) - db(fundamental)
    );
    assert!(output.iter().all(|sample| sample.is_finite()));
    assert!(peak(&output) <= 1.0, "output left the curve bound");
}

#[test]
fn saturation_is_block_size_invariant_and_stable() {
    let plan = steady_plan(
        vec![InsertPlan {
            kind: fx::SATURATION.into(),
            params: params(&fx::SaturationParams {
                drive_db: 24.0,
                tone: 0.5,
                mix: 0.8,
            }),
        }],
        4 * FRAMES,
    );
    let reference = checksum(&render_block_plan(&plan, 4 * FRAMES as usize, &[512]));

    for blocks in [&[][..], &[1][..], &[7, 64, 1024, 33][..]] {
        assert_eq!(
            checksum(&render_block_plan(&plan, 4 * FRAMES as usize, blocks)),
            reference,
            "block plan {blocks:?} diverged"
        );
    }

    let output = render(&plan, 4 * FRAMES as usize);

    assert!(output.iter().all(|sample| sample.is_finite()));
    assert!(peak(&output) <= 1.0);
}

#[test]
fn transient_shaper_is_transparent_at_zero() {
    let dry = render(&burst_plan(Vec::new(), FRAMES, 0, 12_000), FRAMES as usize);
    let wet = render(
        &burst_plan(
            vec![InsertPlan {
                kind: fx::TRANSIENT.into(),
                params: params(&fx::TransientParams {
                    attack: 0.0,
                    sustain: 0.0,
                    output_db: 0.0,
                }),
            }],
            FRAMES,
            0,
            12_000,
        ),
        FRAMES as usize,
    );

    assert_eq!(dry, wet, "neutral settings must be bit-transparent");
}

#[test]
fn transient_shaper_shapes_attack_and_sustain() {
    let shaped = |attack: f32, sustain: f32| {
        render(
            &pluck_plan(
                vec![InsertPlan {
                    kind: fx::TRANSIENT.into(),
                    params: params(&fx::TransientParams {
                        attack,
                        sustain,
                        output_db: 0.0,
                    }),
                }],
                FRAMES,
                24_000,
            ),
            FRAMES as usize,
        )
    };
    let onset = |output: &[f32]| rms(output, 0, 1_500);
    let tail = |output: &[f32]| rms(output, 24_500, 30_000);
    let body = |output: &[f32]| rms(output, 12_000, 23_000);
    let neutral = shaped(0.0, 0.0);
    let punch = shaped(1.0, 0.0);
    let soft = shaped(-1.0, 0.0);
    let hold = shaped(0.0, 1.0);
    let tight = shaped(0.0, -1.0);

    println!(
        "[nodaw] transient: onset neutral {:.4} punch {:.4} soft {:.4}; tail neutral {:.4} hold {:.4} tight {:.4}; body neutral {:.4}",
        onset(&neutral),
        onset(&punch),
        onset(&soft),
        tail(&neutral),
        tail(&hold),
        tail(&tight),
        body(&neutral),
    );

    assert!(
        onset(&punch) > onset(&neutral) * 1.25,
        "attack +1 did not punch"
    );
    assert!(
        onset(&soft) < onset(&neutral) * 0.8,
        "attack -1 did not soften"
    );
    assert!(
        tail(&hold) > tail(&neutral) * 1.25,
        "sustain +1 did not hold"
    );
    assert!(
        tail(&tight) < tail(&neutral) * 0.8,
        "sustain -1 did not tighten"
    );
    let body_ratio = body(&punch) / body(&neutral);

    assert!(
        (0.7..=1.4).contains(&body_ratio),
        "attack moved the body by {body_ratio:.2}"
    );

    for output in [&neutral, &punch, &soft, &hold, &tight] {
        assert!(output.iter().all(|sample| sample.is_finite()));
    }
}

#[test]
fn transient_shaper_is_block_size_invariant_and_bounded() {
    let plan = burst_plan(
        vec![InsertPlan {
            kind: fx::TRANSIENT.into(),
            params: params(&fx::TransientParams {
                attack: 1.0,
                sustain: 1.0,
                output_db: 12.0,
            }),
        }],
        4 * FRAMES,
        0,
        12_000,
    );
    let reference = checksum(&render_block_plan(&plan, 4 * FRAMES as usize, &[256]));

    assert_eq!(
        checksum(&render_block_plan(
            &plan,
            4 * FRAMES as usize,
            &[1, 33, 1024]
        )),
        reference
    );

    let output = render(&plan, 4 * FRAMES as usize);

    assert!(output.iter().all(|sample| sample.is_finite()));
    assert!(
        peak(&output) <= 4.0,
        "peak {} left the bound",
        peak(&output)
    );
}

#[test]
fn delay_sync_resolves_note_divisions() {
    for (division, expected_frames) in [
        (fx::DelaySync::Quarter, 24_000u64),
        (fx::DelaySync::EighthDotted, 18_000),
        (fx::DelaySync::EighthTriplet, 8_000),
        (fx::DelaySync::Sixteenth, 6_000),
    ] {
        assert_eq!(division.frames(120.0, RATE), expected_frames as u32);

        let output = render(
            &burst_plan(
                vec![InsertPlan {
                    kind: fx::DELAY.into(),
                    params: params(&fx::DelayFxParams {
                        frames: 1,
                        feedback: 0.0,
                        mix: 1.0,
                        damping: 0.0,
                        ping_pong: false,
                        sync: Some(division),
                        bpm: 120.0,
                    }),
                }],
                FRAMES,
                0,
                1_200,
            ),
            FRAMES as usize,
        );
        let echo = rms(
            &output,
            expected_frames as usize,
            expected_frames as usize + 1_200,
        );
        let gap = rms(&output, 2_000, expected_frames as usize - 100);

        assert!(
            echo > 0.02,
            "{division:?}: echo at {expected_frames} is silent ({echo})"
        );
        assert!(
            gap < echo * 0.2,
            "{division:?}: dry gap leaked ({gap} vs {echo})"
        );
    }
}

#[test]
fn delay_ping_pong_alternates_channels() {
    let factory = nodaw_dsp::factories::DefaultEffectFactory;
    let mut input = vec![0.0f32; FRAMES as usize * 2];

    for index in 0..1_200 {
        input[index * 2] = libm::sinf(core::f32::consts::TAU * 440.0 * index as f32 / RATE) * 0.5;
    }

    let run = |ping_pong: bool| {
        let mut effect = factory
            .create(
                &InsertPlan {
                    kind: fx::DELAY.into(),
                    params: params(&fx::DelayFxParams {
                        frames: 1,
                        feedback: 0.5,
                        mix: 1.0,
                        damping: 0.0,
                        ping_pong,
                        sync: Some(fx::DelaySync::Sixteenth),
                        bpm: 120.0,
                    }),
                },
                RATE,
            )
            .expect("delay");
        let mut output = vec![0.0f32; input.len()];

        effect.render(&input, &mut output, FRAMES as usize, RATE);

        output
    };
    let first_echo = (6_000usize, 7_200usize);
    let second_echo = (12_000usize, 13_200usize);
    let ping = run(true);
    let plain = run(false);

    assert!(channel_rms(&ping, first_echo.0, first_echo.1, 0) > 0.02);
    assert!(channel_rms(&ping, first_echo.0, first_echo.1, 1) < 0.005);
    assert!(channel_rms(&ping, second_echo.0, second_echo.1, 1) > 0.01);
    assert!(channel_rms(&ping, second_echo.0, second_echo.1, 0) < 0.005);

    assert!(channel_rms(&plain, second_echo.0, second_echo.1, 0) > 0.01);
    assert!(channel_rms(&plain, second_echo.0, second_echo.1, 1) < 0.005);
}

#[test]
fn delay_is_block_size_invariant() {
    let plan = burst_plan(
        vec![InsertPlan {
            kind: fx::DELAY.into(),
            params: params(&fx::DelayFxParams {
                frames: 1,
                feedback: 0.6,
                mix: 0.5,
                damping: 0.4,
                ping_pong: true,
                sync: Some(fx::DelaySync::Eighth),
                bpm: 120.0,
            }),
        }],
        4 * FRAMES,
        0,
        4_800,
    );
    let reference = checksum(&render_block_plan(&plan, 4 * FRAMES as usize, &[512]));

    for blocks in [&[][..], &[1, 64, 1024, 7][..]] {
        assert_eq!(
            checksum(&render_block_plan(&plan, 4 * FRAMES as usize, blocks)),
            reference,
            "block plan {blocks:?} diverged"
        );
    }
}

#[test]
fn chorus_is_transparent_at_zero_mix() {
    let dry = render(&steady_plan(Vec::new(), FRAMES), FRAMES as usize);
    let wet = render(
        &steady_plan(
            vec![InsertPlan {
                kind: fx::CHORUS.into(),
                params: params(&fx::ChorusParams {
                    voices: 3,
                    rate_hz: 1.0,
                    depth_ms: 10.0,
                    spread: 1.0,
                    mix: 0.0,
                }),
            }],
            FRAMES,
        ),
        FRAMES as usize,
    );

    assert_eq!(dry, wet, "mix 0 must be bit-transparent");
}

#[test]
fn chorus_modulates_and_stays_bounded() {
    let output = render(
        &steady_plan(
            vec![InsertPlan {
                kind: fx::CHORUS.into(),
                params: params(&fx::ChorusParams {
                    voices: 4,
                    rate_hz: 1.5,
                    depth_ms: 12.0,
                    spread: 1.0,
                    mix: 0.5,
                }),
            }],
            FRAMES,
        ),
        FRAMES as usize,
    );
    let dry = render(&steady_plan(Vec::new(), FRAMES), FRAMES as usize);
    let windows: Vec<f32> = (0..40)
        .map(|index| rms(&output, 4_000 + index * 960, 4_960 + index * 960))
        .collect();
    let (min, max) = windows
        .iter()
        .fold((f32::MAX, 0.0f32), |(min, max), value| {
            (min.min(*value), max.max(*value))
        });

    println!(
        "[nodaw] chorus window RMS {:.4}..{:.4} (dry {:.4})",
        min,
        max,
        rms(&dry, 6_000, 46_000)
    );

    assert!(max / min.max(1.0e-9) > 1.1, "chorus did not modulate");
    assert!(output.iter().all(|sample| sample.is_finite()));
    assert!(peak(&output) <= 1.0);
}

#[test]
fn chorus_is_block_size_invariant() {
    let plan = steady_plan(
        vec![InsertPlan {
            kind: fx::CHORUS.into(),
            params: params(&fx::ChorusParams {
                voices: 2,
                rate_hz: 0.3,
                depth_ms: 20.0,
                spread: 0.5,
                mix: 0.7,
            }),
        }],
        4 * FRAMES,
    );
    let reference = checksum(&render_block_plan(&plan, 4 * FRAMES as usize, &[512]));

    assert_eq!(
        checksum(&render_block_plan(
            &plan,
            4 * FRAMES as usize,
            &[1, 33, 1024]
        )),
        reference
    );
}

#[test]
fn the_whole_set_chains_block_invariantly() {
    let plan = steady_plan(
        vec![
            InsertPlan {
                kind: fx::SATURATION.into(),
                params: params(&fx::SaturationParams {
                    drive_db: 12.0,
                    tone: 0.3,
                    mix: 0.8,
                }),
            },
            InsertPlan {
                kind: fx::TRANSIENT.into(),
                params: params(&fx::TransientParams {
                    attack: 0.6,
                    sustain: 0.2,
                    output_db: -2.0,
                }),
            },
            InsertPlan {
                kind: fx::CHORUS.into(),
                params: params(&fx::ChorusParams {
                    voices: 3,
                    rate_hz: 0.8,
                    depth_ms: 8.0,
                    spread: 0.7,
                    mix: 0.4,
                }),
            },
            InsertPlan {
                kind: fx::DELAY.into(),
                params: params(&fx::DelayFxParams {
                    frames: 1,
                    feedback: 0.4,
                    mix: 0.3,
                    damping: 0.3,
                    ping_pong: true,
                    sync: Some(fx::DelaySync::EighthDotted),
                    bpm: 120.0,
                }),
            },
        ],
        2 * FRAMES,
    );
    let reference = checksum(&render_block_plan(&plan, 2 * FRAMES as usize, &[512]));
    let output = render_block_plan(&plan, 2 * FRAMES as usize, &[1, 7, 64, 1024, 33]);

    assert_eq!(checksum(&output), reference);
    assert!(output.iter().all(|sample| sample.is_finite()));
}

#[test]
fn effects_leave_no_denormal_tail() {
    let cases = vec![
        InsertPlan {
            kind: fx::SATURATION.into(),
            params: params(&fx::SaturationParams {
                drive_db: 24.0,
                tone: 1.0,
                mix: 1.0,
            }),
        },
        InsertPlan {
            kind: fx::TRANSIENT.into(),
            params: params(&fx::TransientParams {
                attack: 1.0,
                sustain: 1.0,
                output_db: 12.0,
            }),
        },
        InsertPlan {
            kind: fx::DELAY.into(),
            params: params(&fx::DelayFxParams {
                frames: 6_000,
                feedback: 0.4,
                mix: 0.5,
                damping: 0.2,
                ping_pong: true,
                ..Default::default()
            }),
        },
        InsertPlan {
            kind: fx::CHORUS.into(),
            params: params(&fx::ChorusParams {
                voices: 4,
                rate_hz: 2.0,
                depth_ms: 20.0,
                spread: 1.0,
                mix: 1.0,
            }),
        },
    ];

    for insert in cases {
        let output = render(
            &burst_plan(vec![insert], 4 * FRAMES, 0, 4_800),
            4 * FRAMES as usize,
        );
        let tail = peak(&output[(4 * FRAMES as usize - 48_000) * 2..]);

        assert!(
            output.iter().all(|sample| sample.is_finite()),
            "non-finite sample in the tail"
        );
        assert!(tail < 1.0e-9, "tail did not decay: peak {tail}");
    }
}

#[test]
fn new_effects_reject_invalid_params() {
    let cases: Vec<(&str, serde_json::Value)> = vec![
        (
            fx::SATURATION,
            params(&fx::SaturationParams {
                drive_db: 30.0,
                ..Default::default()
            }),
        ),
        (
            fx::TRANSIENT,
            params(&fx::TransientParams {
                attack: 2.0,
                ..Default::default()
            }),
        ),
        (
            fx::CHORUS,
            params(&fx::ChorusParams {
                voices: 1,
                ..Default::default()
            }),
        ),
        (
            fx::DELAY,
            params(&fx::DelayFxParams {
                sync: Some(fx::DelaySync::Quarter),
                bpm: 1_000.0,
                ..Default::default()
            }),
        ),
    ];

    for (kind, params) in cases {
        let plan = steady_plan(
            vec![InsertPlan {
                kind: kind.into(),
                params,
            }],
            FRAMES,
        );
        let Err(error) = Engine::new(&plan, OutputMode::Export) else {
            panic!("{kind} accepted invalid params");
        };

        assert!(
            error.to_string().contains(kind),
            "{kind}: error does not name the field: {error}"
        );
    }
}

use crate::effects::{test_delay_plan, test_filter_plan};
use crate::engine::{Engine, OutputMode};
use crate::instruments::{
    test_instrument_plan, EnvelopeParams, FilterKind, FilterParams, TEST_NOISE, TEST_SAMPLER,
    TEST_SINE,
};
use crate::plan::*;
use crate::soundfont::fixture::{fixture_soundfont, FIXTURE_SOUNDFONT_PATH};
use crate::soundfont::SoundFontLibrary;

mod fixture_amp;
mod fixture_inserts;
mod fixture_kit;
mod fixture_scratch;

pub use fixture_amp::*;
use fixture_amp::{amp_plan, cab_plan};
use fixture_inserts::*;
pub use fixture_kit::{register_fixture_kit, FIXTURE_KIT_PATH};
use fixture_scratch::scratch_track;

pub fn checksum(samples: &[f32]) -> u64 {
    let mut hash = 0xcbf2_9ce4_8422_2325u64;

    for sample in samples {
        for byte in sample.to_bits().to_le_bytes() {
            hash ^= byte as u64;
            hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
        }
    }

    hash
}

pub fn parallel_map<T: Sync, R: Send>(items: &[T], job: impl Fn(&T) -> R + Sync) -> Vec<R> {
    let next = std::sync::atomic::AtomicUsize::new(0);
    let results = std::sync::Mutex::new(Vec::with_capacity(items.len()));
    let cores = std::thread::available_parallelism().map_or(4, |count| count.get());
    let workers = std::env::var("NODAW_TEST_THREADS")
        .ok()
        .and_then(|value| value.parse::<usize>().ok())
        .filter(|count| *count > 0)
        .unwrap_or(cores)
        .min(items.len().max(1));

    std::thread::scope(|scope| {
        for _ in 0..workers {
            scope.spawn(|| loop {
                let index = next.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                let Some(item) = items.get(index) else {
                    break;
                };
                let result = job(item);

                results
                    .lock()
                    .expect("parallel results")
                    .push((index, result));
            });
        }
    });

    let mut results = results.into_inner().expect("parallel results");

    results.sort_by_key(|(index, _)| *index);
    results.into_iter().map(|(_, result)| result).collect()
}

fn envelope(attack_s: f32, decay_s: f32, sustain: f32, release_s: f32) -> EnvelopeParams {
    EnvelopeParams {
        attack_s,
        decay_s,
        sustain,
        release_s,
    }
}

fn filter(kind: FilterKind, cutoff_hz: f32, resonance: f32) -> FilterParams {
    FilterParams {
        kind,
        cutoff_hz,
        resonance,
    }
}

#[allow(clippy::too_many_arguments)]
fn track(
    id: &str,
    kind: &str,
    instrument_gain_db: f32,
    envelope: EnvelopeParams,
    filter: FilterParams,
    gain_db: f32,
    pan: f32,
    bus: &str,
    sends: Vec<SendPlan>,
    inserts: Vec<InsertPlan>,
) -> TrackPlan {
    TrackPlan {
        id: id.into(),
        instrument: test_instrument_plan(kind, instrument_gain_db, envelope, filter),
        gain_db,
        pan,
        mute: false,
        solo: false,
        bus: bus.into(),
        sends,
        inserts,
    }
}

pub fn register_fixture_soundfont() {
    if !SoundFontLibrary::is_registered(FIXTURE_SOUNDFONT_PATH) {
        SoundFontLibrary::register(FIXTURE_SOUNDFONT_PATH, &fixture_soundfont())
            .expect("fixture SoundFont parses");
    }
}

fn family_track(name: &str) -> TrackPlan {
    let instrument = match name {
        "va" => crate::synth::synth_plan(
            crate::synth::SynthParams {
                osc2: crate::synth::params::OscParams {
                    waveform: crate::synth::osc::OscWaveform::Pulse,
                    level: 0.35,
                    fine_cents: 9.0,
                    ..crate::synth::params::OscParams::default()
                },
                unison: 2,
                detune_cents: 12.0,
                lfo: crate::synth::params::SynthLfoParams {
                    pitch_semitones: 0.15,
                    ..crate::synth::params::SynthLfoParams::default()
                },
                ..crate::synth::SynthParams::default()
            },
            -7.0,
        ),
        #[cfg(feature = "plaits")]
        "dx" => {
            let mut params = crate::dx::DxParams {
                algorithm: 5,
                feedback: 4,
                voices: 4,
                ..crate::dx::DxParams::default()
            };

            for (index, (coarse, level)) in [(1, 99), (14, 58), (1, 90), (1, 70), (1, 85), (3, 60)]
                .into_iter()
                .enumerate()
            {
                params.operators[index].coarse = coarse;
                params.operators[index].level = level;
                params.operators[index].velocity_sensitivity = 2;
                params.operators[index].envelope = crate::dx::DxEnvelopeParams {
                    rates: [95, 40, 30, 60],
                    levels: [99, 80, 60, 0],
                };
            }

            params.lfo.pitch_depth = 6;
            crate::dx::dx_plan(params, -7.0)
        }
        "wt" => crate::wavetable::wavetable_plan(
            crate::wavetable::WavetableParams {
                table: 0,
                position: 0.3,
                morph_lfo_rate_hz: 0.25,
                morph_lfo_amount: 0.2,
                ..crate::wavetable::WavetableParams::default()
            },
            -7.0,
        ),
        #[cfg(feature = "plaits")]
        "pl" => crate::plaits::plaits_plan(crate::plaits::PlaitsParams::default(), -7.0),
        "zz" => crate::zzfx::zzfx_plan(crate::zzfx::ZzfxParams::default(), -7.0),
        "vl" => crate::synth::synth_plan(
            crate::synth::SynthParams {
                filter: crate::synth::SynthFilterParams {
                    cutoff_hz: 900.0,
                    resonance: 3.0,
                    env_amount: 0.6,
                    mode: Some(crate::synth::SynthFilterMode::Ladder),
                    ..crate::synth::SynthFilterParams::default()
                },
                ..crate::synth::SynthParams::default()
            },
            -7.0,
        ),
        "gm" => crate::soundfont::soundfont_plan(FIXTURE_SOUNDFONT_PATH, 0, 0, -7.0),
        "gk" => crate::soundfont::soundfont_plan(FIXTURE_SOUNDFONT_PATH, 128, 0, -7.0),
        "kt" => crate::drums::kit::kit_plan(
            crate::drums::kit::KitParams {
                synth: crate::drums::DrumParams::default(),
                samples: crate::drums::kit::KitSamples { path: FIXTURE_KIT_PATH.into(), notes: vec![36, 42], gain_db: -2.0 },
            },
            -7.0,
        ),
        "ps" => crate::patch::patch_plan(
            crate::patch::parse_patch_text(
                "sample s path=fixture-kit/samples/k.wav sound=sfx/lib/test/kick tune=-150 start=0.002 keytrack=on\nfilter f lp cutoff=3000 res=1.2\nenv e a=0.001 d=0.12 s=0.2 r=0.1 -> amp",
            )
            .expect("fixture sample patch parses"),
            -7.0,
        ),
        _ => unreachable!("unknown family track {name}"),
    };

    TrackPlan {
        id: name.into(),
        instrument,
        gain_db: -7.0,
        pan: 0.0,
        mute: false,
        solo: false,
        bus: "music".into(),
        sends: Vec::new(),
        inserts: Vec::new(),
    }
}

pub fn fixture_plan() -> RenderPlan {
    register_fixture_soundfont();
    register_fixture_kit();
    register_fixture_amp();
    register_fixture_amp_441();
    register_fixture_cab();

    let seconds = 48_000u64;
    let mut events = Vec::new();
    #[cfg_attr(not(feature = "plaits"), allow(unused_mut))]
    let mut tracks: Vec<(&str, [u8; 4])> = vec![
        ("pad", [48, 55, 60, 55]),
        ("bass", [36, 36, 43, 41]),
        ("lead", [72, 74, 76, 74]),
        ("keys", [60, 64, 67, 64]),
        ("noise", [55, 60, 62, 55]),
        ("perc", [70, 70, 68, 70]),
        ("va", [48, 52, 55, 52]),
        ("wt", [67, 69, 71, 69]),
        ("zz", [60, 60, 60, 60]),
        ("gm", [57, 60, 64, 69]),
        ("gk", [36, 38, 42, 38]),
        ("kt", [36, 42, 38, 42]),
        ("ps", [60, 55, 62, 58]),
        ("vl", [40, 43, 47, 43]),
    ];

    #[cfg(feature = "plaits")]
    tracks.push(("pl", [72, 71, 69, 67]));
    #[cfg(feature = "plaits")]
    tracks.push(("dx", [60, 64, 67, 64]));

    let mut note_id = 0u64;

    for (track, notes) in &tracks {
        for step in 0..16u64 {
            let note = notes[(step % 4) as usize];
            let start = step * seconds;

            note_id += 1;
            events.push(PlanEvent {
                frame: start,
                kind: PlanEventKind::NoteOn {
                    track: (*track).into(),
                    id: note_id,
                    pitch: note,
                    velocity: 70 + (step % 3) as u8 * 15,
                    articulation: None,
                    glide: false,
                },
            });
            events.push(PlanEvent {
                frame: start + seconds / 2,
                kind: PlanEventKind::NoteOff {
                    track: (*track).into(),
                    id: note_id,
                    pitch: note,
                },
            });
        }
    }

    events.push(PlanEvent {
        frame: 0,
        kind: PlanEventKind::Control {
            track: "pad".into(),
            controller: 64,
            value: 127,
        },
    });
    events.push(PlanEvent {
        frame: 8 * seconds,
        kind: PlanEventKind::Control {
            track: "pad".into(),
            controller: 64,
            value: 0,
        },
    });
    events.push(PlanEvent {
        frame: 4 * seconds,
        kind: PlanEventKind::Control {
            track: "lead".into(),
            controller: 11,
            value: 40,
        },
    });
    events.push(PlanEvent {
        frame: 6 * seconds,
        kind: PlanEventKind::Control {
            track: "lead".into(),
            controller: 11,
            value: 127,
        },
    });
    events.push(PlanEvent {
        frame: 10 * seconds,
        kind: PlanEventKind::PitchBend {
            track: "lead".into(),
            semitones: -2.0,
        },
    });
    events.push(PlanEvent {
        frame: 12 * seconds,
        kind: PlanEventKind::PitchBend {
            track: "lead".into(),
            semitones: 0.0,
        },
    });
    events.sort_by_key(|event| event.frame);

    RenderPlan {
        version: PLAN_VERSION,
        engine: "0.0.1".into(),
        gen: 1,
        sample_rate: INTERNAL_SAMPLE_RATE,
        duration_frames: 16 * seconds,
        tempo_map: TempoMap {
            bpm: 120.0,
            changes: Vec::new(),
            meters: None,
        },
        tracks: vec![
            track(
                "pad",
                TEST_SAMPLER,
                -10.0,
                envelope(0.4, 0.5, 0.8, 1.2),
                filter(FilterKind::Lowpass, 3_000.0, 0.7),
                -6.0,
                -0.3,
                "music",
                Vec::new(),
                vec![reverb_plan(crate::fx::ReverbSpace::Fdn, 0.25, 0)],
            ),
            track(
                "bass",
                TEST_SINE,
                -6.0,
                envelope(0.01, 0.2, 0.7, 0.2),
                filter(FilterKind::Lowpass, 800.0, 0.8),
                -4.0,
                0.0,
                "music",
                Vec::new(),
                vec![
                    transient_plan(0.5, -0.2, 0.0),
                    amp_plan(FIXTURE_AMP_441_PATH, 0.6),
                    sidechain_compressor_plan("noise"),
                ],
            ),
            track(
                "lead",
                TEST_SINE,
                -8.0,
                envelope(0.02, 0.3, 0.75, 0.4),
                filter(FilterKind::Lowpass, 5_000.0, 0.6),
                -5.0,
                0.25,
                "music",
                vec![SendPlan {
                    bus: "fx".into(),
                    gain_db: -12.0,
                }],
                vec![
                    saturation_plan(6.0, 0.2, 0.8),
                    amp_plan(FIXTURE_AMP_PATH, 0.7),
                    cab_plan(),
                    synced_delay_plan(crate::fx::DelaySync::Eighth, 0.35, 0.25),
                ],
            ),
            track(
                "keys",
                TEST_SAMPLER,
                -10.0,
                envelope(0.01, 0.4, 0.5, 0.5),
                filter(FilterKind::Lowpass, 2_500.0, 0.9),
                -7.0,
                0.4,
                "music",
                vec![SendPlan {
                    bus: "fx".into(),
                    gain_db: -15.0,
                }],
                vec![
                    test_filter_plan(2_500.0, 0.9),
                    chorus_plan(3, 0.6, 6.0, 0.8, 0.35),
                ],
            ),
            track(
                "noise",
                TEST_NOISE,
                -18.0,
                envelope(0.005, 0.1, 0.2, 0.15),
                filter(FilterKind::Lowpass, 6_000.0, 0.7),
                -8.0,
                0.0,
                "drums",
                Vec::new(),
                sound_shaping_plans(),
            ),
            family_track("va"),
            family_track("wt"),
            family_track("zz"),
            family_track("gm"),
            family_track("gk"),
            family_track("kt"),
            family_track("ps"),
            family_track("vl"),
            scratch_track(),
            #[cfg(feature = "plaits")]
            family_track("pl"),
            #[cfg(feature = "plaits")]
            family_track("dx"),
            track(
                "perc",
                TEST_SAMPLER,
                -10.0,
                envelope(0.002, 0.15, 0.1, 0.1),
                filter(FilterKind::None, 12_000.0, 0.7),
                -6.0,
                0.1,
                "drums",
                Vec::new(),
                vec![test_delay_plan(120, 0.2, 0.3)],
            ),
        ],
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
                inserts: vec![reverb_plan(crate::fx::ReverbSpace::ChorusHall, 1.0, 960)],
            },
        ],
        master: MasterPlan {
            gain_db: -1.0,
            inserts: Vec::new(),
        },
        events,
        automation: vec![
            AutomationLane {
                scope: None,
                track: "pad".into(),
                target: AutomationTarget::GainDb,
                points: vec![
                    AutomationPoint {
                        frame: 0,
                        value: -14.0,
                        shape: AutomationShape::Linear,
                    },
                    AutomationPoint {
                        frame: 8 * seconds,
                        value: -6.0,
                        shape: AutomationShape::Linear,
                    },
                ],
            },
            AutomationLane {
                scope: None,
                track: "bass".into(),
                target: AutomationTarget::FilterCutoffHz,
                points: vec![
                    AutomationPoint {
                        frame: 0,
                        value: 200.0,
                        shape: AutomationShape::Exp,
                    },
                    AutomationPoint {
                        frame: 12 * seconds,
                        value: 2_000.0,
                        shape: AutomationShape::Linear,
                    },
                ],
            },
            AutomationLane {
                scope: None,
                track: "noise".into(),
                target: AutomationTarget::Insert {
                    slot: 3,
                    param: crate::plan::AutomationParam::CutoffHz,
                },
                points: vec![
                    AutomationPoint {
                        frame: 2 * seconds,
                        value: 300.0,
                        shape: AutomationShape::Exp,
                    },
                    AutomationPoint {
                        frame: 10 * seconds,
                        value: 12_000.0,
                        shape: AutomationShape::Linear,
                    },
                ],
            },
            AutomationLane {
                scope: None,
                track: "noise".into(),
                target: AutomationTarget::Insert {
                    slot: 2,
                    param: crate::plan::AutomationParam::Amount,
                },
                points: vec![
                    AutomationPoint {
                        frame: 4 * seconds,
                        value: 0.0,
                        shape: AutomationShape::Linear,
                    },
                    AutomationPoint {
                        frame: 8 * seconds,
                        value: 1.0,
                        shape: AutomationShape::Linear,
                    },
                ],
            },
            AutomationLane {
                scope: None,
                track: "keys".into(),
                target: AutomationTarget::SendDb { slot: 0 },
                points: vec![
                    AutomationPoint {
                        frame: 0,
                        value: -30.0,
                        shape: AutomationShape::Linear,
                    },
                    AutomationPoint {
                        frame: 12 * seconds,
                        value: -6.0,
                        shape: AutomationShape::Linear,
                    },
                ],
            },
            AutomationLane {
                scope: None,
                track: "lead".into(),
                target: AutomationTarget::Pan,
                points: vec![
                    AutomationPoint {
                        frame: 0,
                        value: -1.0,
                        shape: AutomationShape::Linear,
                    },
                    AutomationPoint {
                        frame: 16 * seconds,
                        value: 1.0,
                        shape: AutomationShape::Linear,
                    },
                ],
            },
        ],
        dependencies: vec![DependencyRef {
            id: "nodaw/internal-test".into(),
            version: "1".into(),
            hash: None,
        }],
        hash: "fixture-v1".into(),
    }
}

pub fn render_frames(plan: &RenderPlan, frames: usize, block: usize) -> Vec<f32> {
    render_block_plan(plan, frames, &[block])
}

pub fn render_block_plan(plan: &RenderPlan, frames: usize, blocks: &[usize]) -> Vec<f32> {
    render_block_plan_with(
        plan,
        frames,
        blocks,
        crate::traits::EngineFactories::default(),
    )
}

pub fn render_block_plan_with(
    plan: &RenderPlan,
    frames: usize,
    blocks: &[usize],
    factories: crate::traits::EngineFactories,
) -> Vec<f32> {
    let mut engine =
        Engine::with_factories(plan, OutputMode::Export, factories).expect("fixture plan is valid");
    let mut output = vec![0.0f32; frames * 2];
    let mut position = 0usize;
    let mut index = 0usize;

    while position < frames {
        let wanted = if blocks.is_empty() {
            frames - position
        } else {
            blocks[index % blocks.len()]
        };
        let block = wanted.clamp(1, frames - position);
        let slice = &mut output[position * 2..(position + block) * 2];
        engine.process(slice);
        position += block;
        index += 1;
    }

    output
}

pub fn fixture_checksum(block: usize, frames: usize) -> u64 {
    checksum(&render_frames(&fixture_plan(), frames, block))
}

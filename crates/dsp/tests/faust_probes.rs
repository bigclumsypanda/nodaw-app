use assert_no_alloc::AllocDisabler;
use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::faust::LicenceDeclarations;
use nodaw_dsp::faust_gen::{jpverb::FaustJpverb, ladder::FaustLadder};
use nodaw_dsp::plan::*;
use nodaw_dsp::synth::{synth_plan, SynthFilterMode, SynthFilterParams, SynthParams};
use nodaw_dsp::testing::{checksum, render_block_plan};

#[global_allocator]
static ALLOCATOR: AllocDisabler = AllocDisabler;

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

fn plan(instrument: InstrumentPlan, events: Vec<PlanEvent>) -> RenderPlan {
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
        hash: "faust-probes".into(),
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

#[test]
fn the_ladder_mode_is_a_four_pole_low_pass() {
    let saw = |mode: Option<SynthFilterMode>| {
        let params = SynthParams {
            filter: SynthFilterParams {
                cutoff_hz: 500.0,
                resonance: 0.9,
                env_amount: 0.0,
                key_track: 0.0,
                mode,
                ..SynthFilterParams::default()
            },
            velocity_filter: 0.0,
            unison: 1,
            ..SynthParams::default()
        };

        mono(
            &render(
                &plan(synth_plan(params, 0.0), vec![note_on(0, 1, 45, 100)]),
                36_000,
            ),
            12_000..36_000,
        )
    };
    let svf = saw(None);
    let ladder = saw(Some(SynthFilterMode::Ladder));
    let db = |channel: &[f32], frequency: f64| 20.0 * goertzel(channel, frequency).log10();
    let fundamental = db(&ladder, 110.0) - db(&svf, 110.0);
    let two_octaves_up = db(&ladder, 1_980.0) - db(&svf, 1_980.0);

    assert!(fundamental.abs() < 4.0, "pass band {fundamental:+.1} dB");
    assert!(
        two_octaves_up < -18.0,
        "two octaves above the cutoff the ladder must be 24 dB/oct deeper: {two_octaves_up:+.1} dB"
    );
}

#[test]
fn the_ladder_voice_renders_block_size_invariant_and_resets_clean() {
    let plan = plan(
        synth_plan(
            SynthParams {
                filter: SynthFilterParams {
                    resonance: 4.0,
                    mode: Some(SynthFilterMode::Ladder),
                    ..SynthFilterParams::default()
                },
                ..SynthParams::default()
            },
            0.0,
        ),
        vec![
            note_on(0, 1, 50, 100),
            note_on(3_001, 2, 57, 80),
            control(5_003, 1, 90),
            control(7_777, 11, 70),
            note_off(20_000, 1, 50),
        ],
    );
    let whole = checksum(&render_block_plan(&plan, 32_000, &[32_000]));

    for blocks in [&[1usize, 7, 128][..], &[23, 25], &[512]] {
        assert_eq!(
            checksum(&render_block_plan(&plan, 32_000, blocks)),
            whole,
            "blocks {blocks:?}"
        );
    }

    let mut engine = Engine::new(&plan, OutputMode::Export).expect("engine");
    let mut first = vec![0.0f32; 32_000 * 2];
    let mut again = vec![0.0f32; 32_000 * 2];

    assert_no_alloc::assert_no_alloc(|| {
        engine.process(&mut first);
        engine.seek(0);
        engine.process(&mut again);
    });
    assert_eq!(
        checksum(&first),
        checksum(&again),
        "reset must clear the voice"
    );
}

#[derive(serde::Deserialize)]
struct Manifest {
    licences: Licences,
    probes: Vec<Probe>,
}

#[derive(serde::Deserialize)]
struct Licences {
    allowed: Vec<String>,
}

#[derive(serde::Deserialize)]
struct Probe {
    name: String,
    functions: Vec<Function>,
}

#[derive(serde::Deserialize)]
struct Function {
    call: String,
    library: String,
    licence: String,
}

#[test]
fn the_manifest_lists_every_direct_library_call() {
    let manifest: Manifest =
        serde_json::from_str(include_str!("../faust/manifest.json")).expect("manifest");

    for (name, source) in [
        ("ladder", include_str!("../faust/ladder.dsp")),
        ("jpverb", include_str!("../faust/jpverb.dsp")),
    ] {
        let probe = manifest
            .probes
            .iter()
            .find(|probe| probe.name == name)
            .expect("probe in manifest");

        for line in source
            .lines()
            .map(|line| line.split("//").next().unwrap_or(""))
        {
            let tokens = line.split(|character: char| {
                !(character.is_ascii_alphanumeric() || character == '_' || character == '.')
            });

            for token in tokens {
                let Some((alias, function)) = token.split_once('.') else {
                    continue;
                };
                let is_call = alias.len() == 2
                    && alias
                        .chars()
                        .all(|character| character.is_ascii_lowercase())
                    && function.chars().next().is_some_and(char::is_alphabetic);

                if is_call {
                    assert!(
                        probe.functions.iter().any(|listed| listed.call == token),
                        "{name}: {token} is not in the manifest"
                    );
                }
            }
        }
    }
}

#[test]
fn generated_code_declares_only_allowed_listed_licences() {
    let manifest: Manifest =
        serde_json::from_str(include_str!("../faust/manifest.json")).expect("manifest");
    let mut declared = Vec::new();
    let mut collect = |name: &str, declarations: LicenceDeclarations| {
        declared.extend(
            declarations
                .0
                .into_iter()
                .map(|(key, licence)| (name.to_owned(), key, licence)),
        );
    };
    let mut ladder = LicenceDeclarations::default();
    let mut jpverb = LicenceDeclarations::default();

    FaustLadder::new().metadata(&mut ladder);
    nodaw_dsp::faust::boxed::<FaustJpverb>().metadata(&mut jpverb);
    collect("ladder", ladder);
    collect("jpverb", jpverb);

    assert!(!declared.is_empty());

    for (probe, key, licence) in declared {
        let entry = manifest
            .probes
            .iter()
            .find(|entry| entry.name == probe)
            .expect("probe in manifest");
        let (library, function) = key
            .trim_end_matches(":license")
            .split_once('/')
            .expect("library/function");
        let listed = entry.functions.iter().any(|listed| {
            listed.library == library
                && listed.call.split_once('.').map(|(_, name)| name) == Some(function)
                && listed.licence == licence
        });

        assert!(
            manifest.licences.allowed.contains(&licence),
            "{probe}: {key} {licence}"
        );
        assert!(listed, "{probe}: {key} ({licence}) is not in the manifest");
    }
}

#[test]
fn generated_code_keeps_the_engine_contract() {
    for (name, code) in [
        ("ladder", include_str!("../src/faust_gen/ladder.rs")),
        ("jpverb", include_str!("../src/faust_gen/jpverb.rs")),
    ] {
        assert!(
            code.starts_with("// @generated by scripts/generate-faust.mjs"),
            "{name}"
        );

        for forbidden in [
            "Vec<",
            "Box<",
            "vec!",
            "String",
            "std::",
            "static mut",
            "unsafe",
            "extern",
            "RwLock",
            "f32::",
        ] {
            assert!(!code.contains(forbidden), "{name} contains {forbidden}");
        }

        assert!(
            !code.contains("F32::sin") && !code.contains("F32::exp") && !code.contains("F32::tan"),
            "{name}: float intrinsics must go through libm"
        );
    }
}

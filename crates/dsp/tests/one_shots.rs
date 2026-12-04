use nodaw_dsp::drums::kit::{kit_plan, KitParams, KitSamples};
use nodaw_dsp::drums::{drum_plan, DrumParams};
use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::patch::{parse_patch_text, patch_plan};
use nodaw_dsp::plan::*;
use nodaw_dsp::sampler::{SfizzParams, SFIZZ};
use nodaw_dsp::testing::{register_fixture_kit, FIXTURE_KIT_PATH};

const RATE: u32 = 48_000;

fn plan(instrument: InstrumentPlan, notes: &[u8]) -> RenderPlan {
    let events = notes
        .iter()
        .enumerate()
        .map(|(index, pitch)| PlanEvent {
            frame: index as u64 * 12_000,
            kind: PlanEventKind::NoteOn {
                track: "t".into(),
                id: index as u64 + 1,
                pitch: *pitch,
                velocity: 100,
                articulation: None,
                glide: false,
            },
        })
        .collect();

    RenderPlan {
        version: PLAN_VERSION,
        engine: "test".into(),
        gen: 1,
        sample_rate: RATE,
        duration_frames: u64::from(RATE) * 2,
        tempo_map: TempoMap {
            bpm: 120.0,
            changes: Vec::new(),
            meters: None,
        },
        tracks: vec![TrackPlan {
            id: "t".into(),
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
        hash: "one-shots".into(),
    }
}

fn render(plan: &RenderPlan, frames: usize) -> Vec<f32> {
    let mut engine = Engine::new(plan, OutputMode::Export).expect("engine");
    let mut out = vec![0.0f32; frames * 2];

    engine.process(&mut out);

    out
}

fn energy(samples: &[f32]) -> f64 {
    samples
        .iter()
        .map(|sample| f64::from(*sample).powi(2))
        .sum()
}

fn kit() -> InstrumentPlan {
    register_fixture_kit();

    kit_plan(
        KitParams {
            synth: DrumParams::default(),
            samples: KitSamples {
                path: FIXTURE_KIT_PATH.into(),
                notes: vec![36, 42],
                gain_db: 0.0,
            },
        },
        0.0,
    )
}

#[test]
fn a_kit_plays_recorded_lanes_from_samples_and_the_rest_from_the_models() {
    let snare_kit = render(&plan(kit(), &[38]), 12_000);
    let snare_synth = render(&plan(drum_plan(DrumParams::default(), 0.0), &[38]), 12_000);
    let kick_kit = render(&plan(kit(), &[36]), 12_000);
    let kick_synth = render(&plan(drum_plan(DrumParams::default(), 0.0), &[36]), 12_000);

    assert_eq!(
        snare_kit, snare_synth,
        "a synth lane must sound exactly as the drum kit"
    );
    assert!(energy(&kick_kit) > 1.0, "the recorded kick is silent");
    assert_ne!(
        kick_kit, kick_synth,
        "a recorded lane must not play the model"
    );
}

#[test]
fn a_registered_sfz_plays_through_the_own_subset_on_every_target() {
    register_fixture_kit();

    let sampler = InstrumentPlan {
        kind: SFIZZ.into(),
        gain_db: 0.0,
        params: serde_json::to_value(SfizzParams {
            path: FIXTURE_KIT_PATH.into(),
            layers: Vec::new(),
        })
        .expect("params"),
    };
    let hats = render(&plan(sampler, &[42, 42]), 24_000);
    let (first, second) = hats.split_at(24_000);

    assert!(
        energy(first) > 0.1 && energy(second) > 0.1,
        "both round robins must sound"
    );
    assert_ne!(first, second, "round robin must alternate the hat samples");
}

fn sample_patch(arguments: &str) -> InstrumentPlan {
    register_fixture_kit();

    let text = format!(
        "sample s path=fixture-kit/samples/k.wav {arguments}\nenv e a=0 d=0 s=1 r=0.01 -> amp"
    );

    patch_plan(parse_patch_text(&text).expect("patch parses"), 0.0)
}

fn length(samples: &[f32]) -> usize {
    samples
        .chunks(2)
        .rposition(|frame| frame[0].abs() > 1.0e-4)
        .unwrap_or(0)
}

#[test]
fn a_sample_source_follows_tune_start_and_key() {
    let plain = render(&plan(sample_patch(""), &[60]), 12_000);
    let octave_up = render(&plan(sample_patch("tune=1200"), &[60]), 12_000);
    let keyed_up = render(&plan(sample_patch("keytrack=on"), &[72]), 12_000);
    let unkeyed = render(&plan(sample_patch(""), &[72]), 12_000);
    let late = render(&plan(sample_patch("start=0.05"), &[60]), 12_000);

    assert!(
        (length(&octave_up) as f64 / length(&plain) as f64 - 0.5).abs() < 0.02,
        "+1200 cents must halve the length"
    );
    assert_eq!(keyed_up, octave_up, "keytrack must follow the note from C4");
    assert_eq!(
        unkeyed, plain,
        "without keytrack the note must not change the pitch"
    );
    assert!(
        (length(&plain) - length(&late)) as i64 - 2_400 < 24,
        "start must skip 50 ms"
    );
}

#[test]
fn a_missing_sample_fails_the_patch_instead_of_playing_silence() {
    let text = "sample s path=no-such-pack/samples/x.wav";
    let params = parse_patch_text(text).expect("patch parses");

    assert!(
        Engine::new(&plan(patch_plan(params, 0.0), &[60]), OutputMode::Export).is_err(),
        "an unreadable sample must fail the plan"
    );
}

#[derive(serde::Deserialize)]
struct LibraryFixture {
    variants: Vec<RenderPlan>,
}

fn library_variants(path: &str) -> Vec<RenderPlan> {
    let fixture: LibraryFixture = serde_json::from_str(include_str!(
        "../../../tests/Application/Audio/Config/sfx-library-variants.fixture.json"
    ))
    .expect("fixture");

    fixture
        .variants
        .into_iter()
        .map(|mut plan| {
            for track in &mut plan.tracks {
                track.inserts.clear();

                for node in track.instrument.params["nodes"]
                    .as_array_mut()
                    .expect("patch nodes")
                {
                    if node["kind"] == "sample" {
                        node["path"] = serde_json::Value::from(path);
                    }
                }
            }

            plan.buses.iter_mut().for_each(|bus| bus.inserts.clear());
            plan.master.inserts.clear();
            plan
        })
        .collect()
}

fn content_root() -> std::path::PathBuf {
    std::env::var("NODAW_CONTENT_DIR")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|_| {
            std::path::PathBuf::from(std::env::var("HOME").unwrap_or_default())
                .join(".cache/nodaw/content")
        })
}

fn installed_library_samples(root: &std::path::Path) -> Vec<String> {
    ["sfx-ui", "sfx-impacts", "sfx-foley", "sfx-scifi"]
        .iter()
        .filter_map(|pack| {
            let text = std::fs::read_to_string(root.join(pack).join("pack.json")).ok()?;
            let manifest: serde_json::Value = serde_json::from_str(&text).ok()?;
            let instruments = manifest["instruments"].as_array()?.clone();

            Some(
                [0, instruments.len() / 2]
                    .into_iter()
                    .filter_map(move |index| {
                        instruments.get(index)?["sample"]
                            .as_str()
                            .map(|sample| format!("{pack}/{sample}"))
                    })
                    .collect::<Vec<_>>(),
            )
        })
        .flatten()
        .collect()
}

fn event_levels(samples: &[f32]) -> (f32, f32) {
    let window = &samples[..samples.len().min(24_000 * 2)];
    let rms =
        (window.iter().map(|sample| sample * sample).sum::<f32>() / window.len() as f32).sqrt();
    let peak = window
        .iter()
        .fold(0.0f32, |peak, sample| peak.max(sample.abs()));

    (20.0 * rms.max(1e-9).log10(), 20.0 * peak.max(1e-9).log10())
}

#[test]
fn library_variants_are_level_matched_and_distinct() {
    use nodaw_dsp::factories::DefaultInstrumentFactory;
    use nodaw_dsp::traits::EngineFactories;
    use std::sync::Arc;

    register_fixture_kit();

    let root = content_root();
    let mut sources = vec!["fixture-kit/samples/k.wav".to_string()];

    sources.extend(installed_library_samples(&root));

    let mut problems = Vec::new();

    for source in &sources {
        let renders: Vec<Vec<f32>> = library_variants(source)
            .iter()
            .map(|plan| {
                let factories = EngineFactories {
                    instruments: Arc::new(DefaultInstrumentFactory::exporting(Some(root.clone()))),
                    effects: EngineFactories::default().effects,
                };
                let mut engine = Engine::with_factories(plan, OutputMode::Export, factories)
                    .expect("variant plan");
                let mut out = vec![0.0f32; 48_000 * 2];

                engine.process(&mut out);
                out
            })
            .collect();
        let levels: Vec<(f32, f32)> = renders.iter().map(|render| event_levels(render)).collect();
        let spread = |pick: fn(&(f32, f32)) -> f32| {
            let values: Vec<f32> = levels.iter().map(pick).collect();

            values.iter().copied().fold(f32::MIN, f32::max)
                - values.iter().copied().fold(f32::MAX, f32::min)
        };
        let (rms_spread, peak_spread) = (spread(|level| level.0), spread(|level| level.1));
        let identical = renders.windows(2).any(|pair| pair[0] == pair[1]);

        eprintln!("[library-variants] {source}: RMS spread {rms_spread:.2} dB, peak spread {peak_spread:.2} dB");

        if rms_spread > 2.0 || peak_spread > 2.0 || identical {
            problems.push(format!("{source}: RMS spread {rms_spread:.2} dB, peak spread {peak_spread:.2} dB, identical neighbors {identical}"));
        }
    }

    assert!(problems.is_empty(), "{}", problems.join("\n"));
}

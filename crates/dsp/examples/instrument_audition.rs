use std::path::{Path, PathBuf};
use std::sync::Arc;

use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::export::encode_wav_16;
use nodaw_dsp::factories::DefaultInstrumentFactory;
use nodaw_dsp::plan::*;
use nodaw_dsp::sampler::sfizz::sfizz_plan;
use nodaw_dsp::traits::EngineFactories;

const SILENT_DBFS: f32 = -60.0;
const PHRASE_FRAMES: usize = 4 * 48_000;
const PHRASE_START: u64 = 2_400;

struct Options {
    root: PathBuf,
    out: PathBuf,
    only: Option<String>,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct Chain {
    id: String,
    makeup_db: f32,
    inserts: Vec<InsertPlan>,
}

#[derive(serde::Deserialize)]
struct Chains {
    chains: Vec<Chain>,
}

fn parse_options() -> Options {
    let mut args = std::env::args().skip(1);
    let mut root = None;
    let mut out = PathBuf::from("reference-runs/instruments");
    let mut only = None;

    while let Some(argument) = args.next() {
        match argument.as_str() {
            "--out" => out = PathBuf::from(args.next().expect("--out needs a folder")),
            "--only" => only = args.next(),
            _ => root = Some(PathBuf::from(argument)),
        }
    }

    Options {
        root: root
            .expect("usage: instrument_audition <content root> [--out <dir>] [--only <pack>]"),
        out,
        only,
    }
}

fn event(frame: u64, kind: PlanEventKind) -> PlanEvent {
    PlanEvent { frame, kind }
}

fn phrase(low: u8, switch: &serde_json::Value) -> Vec<PlanEvent> {
    let mut events = Vec::new();

    if let Some(cc) = switch["cc"].as_object() {
        events.push(event(
            0,
            PlanEventKind::Control {
                track: "audition".into(),
                controller: cc["controller"].as_u64().expect("controller") as u8,
                value: cc["value"].as_u64().expect("value") as u8,
            },
        ));
    }

    if let Some(note) = switch["keyswitch"].as_u64() {
        events.push(event(
            0,
            PlanEventKind::NoteOn {
                track: "audition".into(),
                id: 1_000,
                pitch: note as u8,
                velocity: 1,
                articulation: None,
                glide: false,
            },
        ));
        events.push(event(
            1,
            PlanEventKind::NoteOff {
                track: "audition".into(),
                id: 1_000,
                pitch: note as u8,
            },
        ));
    }

    let root = low + 12;
    let steps: [(u64, u8, u64); 7] = [
        (0, 0, 18_000),
        (21_000, 7, 18_000),
        (42_000, 12, 18_000),
        (63_000, 16, 18_000),
        (96_000, 0, 72_000),
        (96_000, 4, 72_000),
        (96_000, 7, 72_000),
    ];

    for (index, (start, interval, length)) in steps.iter().enumerate() {
        let id = index as u64 + 1;
        let pitch = root + interval;

        events.push(event(
            PHRASE_START + start,
            PlanEventKind::NoteOn {
                track: "audition".into(),
                id,
                pitch,
                velocity: 96,
                articulation: None,
                glide: false,
            },
        ));
        events.push(event(
            PHRASE_START + start + length,
            PlanEventKind::NoteOff {
                track: "audition".into(),
                id,
                pitch,
            },
        ));
    }

    events.sort_by_key(|event| event.frame);

    events
}

enum Material {
    Range(u8),
    Keys(Vec<u8>),
    Lanes(Vec<(u8, Vec<(u8, u8)>)>),
}

impl Material {
    fn of(root: &Path, pack: &str, entry: &serde_json::Value) -> Self {
        if let Some(map) = entry["drumMap"].as_object() {
            return Self::Lanes(
                map.values()
                    .filter_map(|lane| {
                        let note = lane["notes"].as_array()?.first()?.as_u64()? as u8;
                        let controls = lane["cc"]
                            .as_object()
                            .map(|cc| {
                                cc.iter()
                                    .filter_map(|(controller, value)| {
                                        Some((controller.parse().ok()?, value.as_u64()? as u8))
                                    })
                                    .collect()
                            })
                            .unwrap_or_default();

                        Some((note, controls))
                    })
                    .collect(),
            );
        }

        if let Some(low) = entry["playableRange"][0].as_u64() {
            return Self::Range(low as u8);
        }

        let path = root.join(pack).join(entry["path"].as_str().expect("path"));
        let text = std::fs::read_to_string(path).unwrap_or_default();
        let mut keys: Vec<u8> = text
            .split_whitespace()
            .filter_map(|token| {
                token
                    .strip_prefix("pitch_keycenter=")
                    .or_else(|| token.strip_prefix("lokey="))
            })
            .filter_map(|value| value.parse().ok())
            .collect();

        keys.sort_unstable();
        keys.dedup();

        Self::Keys(keys)
    }

    fn events(&self, switch: &serde_json::Value) -> Vec<PlanEvent> {
        match self {
            Self::Range(low) => phrase(*low, switch),
            Self::Keys(keys) => {
                let step = (keys.len() / 8).max(1);
                let notes: Vec<(u8, Vec<(u8, u8)>)> = keys
                    .iter()
                    .step_by(step)
                    .take(8)
                    .map(|key| (*key, Vec::new()))
                    .collect();

                sequence(&notes, 21_000)
            }
            Self::Lanes(lanes) => sequence(lanes, 9_000),
        }
    }
}

fn sequence(notes: &[(u8, Vec<(u8, u8)>)], spacing: u64) -> Vec<PlanEvent> {
    let mut events = Vec::new();

    for (index, (pitch, controls)) in notes.iter().enumerate() {
        let start = PHRASE_START + index as u64 * spacing;
        let id = index as u64 + 1;

        for (controller, value) in controls {
            events.push(event(
                start,
                PlanEventKind::Control {
                    track: "audition".into(),
                    controller: *controller,
                    value: *value,
                },
            ));
        }

        events.push(event(
            start,
            PlanEventKind::NoteOn {
                track: "audition".into(),
                id,
                pitch: *pitch,
                velocity: 100,
                articulation: None,
                glide: false,
            },
        ));
        events.push(event(
            start + spacing - 600,
            PlanEventKind::NoteOff {
                track: "audition".into(),
                id,
                pitch: *pitch,
            },
        ));
    }

    events.sort_by_key(|event| event.frame);
    events
}

fn plan(
    sfz: String,
    gain_db: f32,
    inserts: Vec<InsertPlan>,
    fader_db: f32,
    events: Vec<PlanEvent>,
) -> RenderPlan {
    let instrument_gain = gain_db.min(24.0);

    RenderPlan {
        version: PLAN_VERSION,
        engine: "instrument-audition".into(),
        gen: 1,
        sample_rate: INTERNAL_SAMPLE_RATE,
        duration_frames: PHRASE_FRAMES as u64,
        tempo_map: TempoMap {
            bpm: 120.0,
            changes: Vec::new(),
            meters: None,
        },
        tracks: vec![TrackPlan {
            id: "audition".into(),
            instrument: sfizz_plan(sfz, instrument_gain),
            gain_db: -8.0 + fader_db + (gain_db - instrument_gain).max(0.0),
            pan: 0.0,
            mute: false,
            solo: false,
            bus: "master".into(),
            sends: Vec::new(),
            inserts,
        }],
        buses: Vec::new(),
        master: MasterPlan {
            gain_db: -1.0,
            inserts: Vec::new(),
        },
        events,
        automation: Vec::new(),
        dependencies: Vec::new(),
        hash: "instrument-audition".into(),
    }
}

fn render(root: &Path, plan: &RenderPlan) -> Vec<f32> {
    let factories = EngineFactories {
        instruments: Arc::new(DefaultInstrumentFactory::exporting(Some(
            root.to_path_buf(),
        ))),
        effects: EngineFactories::default().effects,
    };
    let mut engine = Engine::with_factories(plan, OutputMode::Export, factories).expect("plan");
    let mut output = vec![0.0f32; PHRASE_FRAMES * 2];

    engine.process(&mut output);

    output
}

fn peak_dbfs(samples: &[f32]) -> f32 {
    20.0 * samples
        .iter()
        .fold(0.0f32, |peak, sample| peak.max(sample.abs()))
        .max(1.0e-9)
        .log10()
}

fn main() {
    let options = parse_options();
    let chains: Chains = serde_json::from_str(include_str!(
        "../../../tests/Application/Audio/Config/instrument-chains.fixture.json"
    ))
    .expect("chain fixture");
    let mut silent = Vec::new();
    let mut folders: Vec<PathBuf> = std::fs::read_dir(&options.root)
        .expect("content root")
        .flatten()
        .map(|entry| entry.path())
        .collect();

    folders.sort();
    println!("| instrument | articulation | chain | peak dBFS |\n|---|---|---|---|");

    for folder in folders {
        let Ok(text) = std::fs::read_to_string(folder.join("pack.json")) else {
            continue;
        };
        let manifest: serde_json::Value = serde_json::from_str(&text).expect("manifest");
        let pack = manifest["id"].as_str().expect("pack id");

        if options.only.as_deref().is_some_and(|only| only != pack) {
            continue;
        }

        for entry in manifest["instruments"].as_array().into_iter().flatten() {
            if entry["bank"].is_u64() {
                continue;
            }

            let id = entry["id"].as_str().expect("id");
            let material = Material::of(&options.root, pack, entry);
            let base_gain = entry["gainDb"].as_f64().expect("gainDb") as f32;
            let chain = entry["defaultChain"]
                .as_str()
                .and_then(|name| chains.chains.iter().find(|chain| chain.id == name));
            let chain_gain = entry["chainGainDb"]
                .as_f64()
                .map(|gain| gain as f32)
                .or(chain.map(|chain| chain.makeup_db))
                .unwrap_or(0.0);
            let default_name = entry["defaultArticulation"].as_str().unwrap_or("default");
            let mut articulations: Vec<(String, serde_json::Value)> = entry["articulations"]
                .as_object()
                .map(|map| {
                    map.iter()
                        .map(|(name, form)| (name.clone(), form.clone()))
                        .collect()
                })
                .unwrap_or_default();

            if articulations.is_empty() {
                articulations.push((default_name.to_owned(), serde_json::Value::Null));
            }

            let out = options.out.join(id.replace('/', "__"));

            std::fs::create_dir_all(&out).expect("audition folder");

            for (name, form) in &articulations {
                let path = form["path"]
                    .as_str()
                    .unwrap_or(entry["path"].as_str().expect("path"));
                let gain = form["gainDb"]
                    .as_f64()
                    .map_or(base_gain, |gain| gain as f32);
                let sfz = format!("{pack}/{path}");
                let mut renders = vec![(
                    name.clone(),
                    chain.map(|chain| chain.inserts.clone()).unwrap_or_default(),
                    chain_gain,
                )];

                if name == default_name && chain.is_some() {
                    renders.push((format!("{name}-dry"), Vec::new(), 0.0));
                }

                for (file, inserts, fader) in renders {
                    let output = render(
                        &options.root,
                        &plan(
                            sfz.clone(),
                            gain,
                            inserts.clone(),
                            fader,
                            material.events(form),
                        ),
                    );
                    let peak = peak_dbfs(&output);
                    let chain_name = if inserts.is_empty() {
                        "dry"
                    } else {
                        chain.map_or("dry", |chain| chain.id.as_str())
                    };

                    std::fs::write(
                        out.join(format!("{file}.wav")),
                        encode_wav_16(&output, 48_000, None),
                    )
                    .expect("audition wav");
                    println!("| {id} | {name} | {chain_name} | {peak:.1} |");

                    if peak < SILENT_DBFS {
                        silent.push(format!("{id} {file}"));
                    }
                }
            }
        }
    }

    if !silent.is_empty() {
        eprintln!(
            "[instrument-audition] silent renders: {}",
            silent.join(", ")
        );
        std::process::exit(1);
    }
}

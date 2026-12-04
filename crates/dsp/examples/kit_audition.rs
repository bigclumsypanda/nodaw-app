use std::path::{Path, PathBuf};
use std::sync::Arc;

use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::export::encode_wav_16;
use nodaw_dsp::factories::DefaultInstrumentFactory;
use nodaw_dsp::plan::*;
use nodaw_dsp::sampler::sfizz::sfizz_plan;
use nodaw_dsp::traits::EngineFactories;

const SILENT_DBFS: f32 = -60.0;
const LANE_FRAMES: usize = 96_000;

struct Options {
    root: PathBuf,
    out: PathBuf,
    only: Option<String>,
}

fn parse_options() -> Options {
    let mut args = std::env::args().skip(1);
    let mut root = None;
    let mut out = PathBuf::from("reference-runs/kits");
    let mut only = None;

    while let Some(argument) = args.next() {
        match argument.as_str() {
            "--out" => out = PathBuf::from(args.next().expect("--out needs a folder")),
            "--only" => only = args.next(),
            _ => root = Some(PathBuf::from(argument)),
        }
    }

    Options {
        root: root.expect("usage: kit_audition <content root> [--out <dir>] [--only <pack>]"),
        out,
        only,
    }
}

fn lane_events(entry: &serde_json::Value) -> Vec<PlanEvent> {
    let pitch = entry["notes"][0].as_u64().expect("lane note") as u8;
    let mut events: Vec<PlanEvent> = entry["cc"]
        .as_object()
        .into_iter()
        .flatten()
        .map(|(controller, value)| PlanEvent {
            frame: 0,
            kind: PlanEventKind::Control {
                track: "kit".into(),
                controller: controller.parse().expect("controller"),
                value: value.as_u64().expect("cc value") as u8,
            },
        })
        .collect();

    events.push(PlanEvent {
        frame: 0,
        kind: PlanEventKind::NoteOn {
            track: "kit".into(),
            id: 1,
            pitch,
            velocity: 100,
            articulation: None,
            glide: false,
        },
    });

    events
}

fn plan(sfz: String, gain_db: f32, events: Vec<PlanEvent>) -> RenderPlan {
    let instrument_gain = gain_db.min(24.0);
    let mut instrument = sfizz_plan(sfz, 0.0);

    instrument.gain_db += instrument_gain;

    RenderPlan {
        version: PLAN_VERSION,
        engine: "kit-audition".into(),
        gen: 1,
        sample_rate: INTERNAL_SAMPLE_RATE,
        duration_frames: LANE_FRAMES as u64,
        tempo_map: TempoMap {
            bpm: 120.0,
            changes: Vec::new(),
            meters: None,
        },
        tracks: vec![TrackPlan {
            id: "kit".into(),
            instrument,
            gain_db: -8.0 + (gain_db - instrument_gain).max(0.0),
            pan: 0.0,
            mute: false,
            solo: false,
            bus: "master".into(),
            sends: Vec::new(),
            inserts: Vec::new(),
        }],
        buses: Vec::new(),
        master: MasterPlan {
            gain_db: -1.0,
            inserts: Vec::new(),
        },
        events,
        automation: Vec::new(),
        dependencies: Vec::new(),
        hash: "kit-audition".into(),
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
    let mut output = vec![0.0f32; LANE_FRAMES * 2];

    engine.process(&mut output);

    output
}

fn peak_dbfs(samples: &[f32]) -> f32 {
    let peak = samples
        .iter()
        .fold(0.0f32, |peak, sample| peak.max(sample.abs()));

    20.0 * peak.max(1.0e-9).log10()
}

fn main() {
    let options = parse_options();
    let mut silent = Vec::new();
    let mut folders: Vec<PathBuf> = std::fs::read_dir(&options.root)
        .expect("content root")
        .flatten()
        .map(|entry| entry.path())
        .collect();

    folders.sort();
    println!("| kit | lane | note | peak dBFS |\n|---|---|---|---|");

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
            let path = entry["path"].as_str().expect("path");
            let Some(map) = entry["drumMap"]
                .as_object()
                .filter(|_| path.ends_with(".sfz"))
            else {
                continue;
            };
            let id = entry["id"].as_str().expect("id");
            let gain = entry["gainDb"].as_f64().expect("gainDb") as f32;
            let folder = options.out.join(id.replace('/', "__"));

            std::fs::create_dir_all(&folder).expect("audition folder");

            for (lane, lane_entry) in map {
                let output = render(
                    &options.root,
                    &plan(format!("{pack}/{path}"), gain, lane_events(lane_entry)),
                );
                let peak = peak_dbfs(&output);

                std::fs::write(
                    folder.join(format!("{}.wav", lane.replace(':', "-"))),
                    encode_wav_16(&output, 48_000, None),
                )
                .expect("lane wav");
                println!(
                    "| {id} | `{lane}` | {} | {peak:.1} |",
                    lane_entry["notes"][0]
                );

                if peak < SILENT_DBFS {
                    silent.push(format!("{id} `{lane}`"));
                }
            }
        }
    }

    if !silent.is_empty() {
        eprintln!("[kit-audition] silent lanes: {}", silent.join(", "));
        std::process::exit(1);
    }
}

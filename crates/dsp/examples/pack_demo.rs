use std::path::{Path, PathBuf};
use std::sync::Arc;

use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::export::encode_wav_16;
use nodaw_dsp::factories::DefaultInstrumentFactory;
use nodaw_dsp::plan::*;
use nodaw_dsp::sampler::sfizz::sfizz_plan;
use nodaw_dsp::soundfont::soundfont_plan;
use nodaw_dsp::traits::EngineFactories;
use serde_json::Value;

const RATE: u64 = 48_000;
const CLIP_FRAMES: u64 = 6 * RATE;
const EIGHTH: u64 = RATE / 4;
const TARGET_PEAK: f32 = 0.891;

fn main() {
    let mut args = std::env::args().skip(1);
    let usage = "usage: pack_demo <content root> <out dir>";
    let root = PathBuf::from(args.next().expect(usage));
    let out = PathBuf::from(args.next().expect(usage));

    std::fs::create_dir_all(&out).expect("out dir");

    let mut packs: Vec<PathBuf> = std::fs::read_dir(&root)
        .expect("content root")
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| path.join("pack.json").is_file())
        .collect();

    packs.sort();

    for pack in packs {
        let manifest: Value = serde_json::from_str(
            &std::fs::read_to_string(pack.join("pack.json")).expect("manifest"),
        )
        .expect("json");
        let id = manifest["id"].as_str().expect("id").to_owned();
        let Some(instrument) = manifest["instruments"]
            .as_array()
            .and_then(|list| list.first())
        else {
            continue;
        };
        let output = render(&root, &id, instrument);
        let peak = output
            .iter()
            .fold(0.0f32, |max, sample| max.max(sample.abs()));

        if peak < 1e-4 {
            eprintln!("[pack-demo] {id}: silent, skipped");
            continue;
        }

        let scaled: Vec<f32> = output
            .iter()
            .map(|sample| sample * TARGET_PEAK / peak)
            .collect();

        std::fs::write(
            out.join(format!("{id}.wav")),
            encode_wav_16(&scaled, RATE as u32, None),
        )
        .expect("demo wav");
        eprintln!(
            "[pack-demo] {id}: {}",
            instrument["id"].as_str().unwrap_or("?")
        );
    }
}

fn render(root: &Path, pack: &str, instrument: &Value) -> Vec<f32> {
    let path = format!("{pack}/{}", instrument["path"].as_str().expect("path"));
    let gain = instrument["gainDb"].as_f64().unwrap_or(0.0) as f32;
    let plan_instrument = match (instrument["bank"].as_u64(), instrument["program"].as_u64()) {
        (Some(bank), Some(program)) => {
            soundfont_plan(path, bank as u16, program as u8, gain.min(24.0))
        }
        _ => sfizz_plan(path, gain.min(24.0)),
    };
    let events = if instrument["drumMap"].is_object() {
        groove(&instrument["drumMap"])
    } else {
        phrase(instrument)
    };
    let plan = RenderPlan {
        version: PLAN_VERSION,
        engine: "pack-demo".into(),
        gen: 1,
        sample_rate: INTERNAL_SAMPLE_RATE,
        duration_frames: CLIP_FRAMES,
        tempo_map: TempoMap {
            bpm: 120.0,
            changes: Vec::new(),
            meters: None,
        },
        tracks: vec![TrackPlan {
            id: "demo".into(),
            instrument: plan_instrument,
            gain_db: (gain - 24.0).max(0.0),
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
        hash: format!("pack-demo-{pack}"),
    };
    let factories = EngineFactories {
        instruments: Arc::new(DefaultInstrumentFactory::exporting(Some(
            root.to_path_buf(),
        ))),
        effects: EngineFactories::default().effects,
    };
    let mut engine = Engine::with_factories(&plan, OutputMode::Export, factories).expect("plan");
    let mut output = vec![0.0f32; CLIP_FRAMES as usize * 2];

    engine.process(&mut output);

    output
}

fn note(
    events: &mut Vec<PlanEvent>,
    id: u64,
    (start, pitch, length): (u64, u8, u64),
    velocity: u8,
) {
    events.push(PlanEvent {
        frame: start,
        kind: PlanEventKind::NoteOn {
            track: "demo".into(),
            id,
            pitch,
            velocity,
            articulation: None,
            glide: false,
        },
    });
    events.push(PlanEvent {
        frame: start + length,
        kind: PlanEventKind::NoteOff {
            track: "demo".into(),
            id,
            pitch,
        },
    });
}

fn phrase(instrument: &Value) -> Vec<PlanEvent> {
    let range = instrument["playableRange"].as_array().map(|pair| {
        (
            pair[0].as_u64().unwrap_or(48) as u8,
            pair[1].as_u64().unwrap_or(84) as u8,
        )
    });
    let (low, high) = range.unwrap_or((48, 84));
    let root = (low.max(48) + high.min(84)) / 2 - 6;
    let mut events = Vec::new();

    for (index, interval) in [0u8, 4, 7, 12, 16, 12, 7, 4].iter().enumerate() {
        note(
            &mut events,
            index as u64 + 1,
            (index as u64 * EIGHTH, root + interval, EIGHTH),
            92,
        );
    }

    for (index, interval) in [0u8, 4, 7].iter().enumerate() {
        note(
            &mut events,
            20 + index as u64,
            (8 * EIGHTH, root + interval, 8 * EIGHTH),
            84,
        );
    }

    events.sort_by_key(|event| event.frame);
    events
}

fn groove(map: &Value) -> Vec<PlanEvent> {
    let lane = |name: &str| -> Option<(u8, Vec<(u8, u8)>)> {
        let entry = &map[name];
        let pitch = entry["notes"].as_array()?.first()?.as_u64()? as u8;
        let controls = entry["cc"]
            .as_object()
            .map(|cc| {
                cc.iter()
                    .filter_map(|(controller, value)| {
                        Some((controller.parse().ok()?, value.as_u64()? as u8))
                    })
                    .collect()
            })
            .unwrap_or_default();

        Some((pitch, controls))
    };
    let mut events = Vec::new();
    let mut id = 0u64;

    for step in 0..32u64 {
        let hits = [
            ("k", step % 8 == 0 || step % 8 == 5),
            ("s", step % 8 == 4),
            ("t1", step % 8 == 4),
            ("h", step % 2 == 0),
        ];

        for (name, plays) in hits {
            let Some((pitch, controls)) = lane(name).filter(|_| plays) else {
                continue;
            };

            for (controller, value) in controls {
                events.push(PlanEvent {
                    frame: step * EIGHTH / 2,
                    kind: PlanEventKind::Control {
                        track: "demo".into(),
                        controller,
                        value,
                    },
                });
            }

            id += 1;
            note(
                &mut events,
                id,
                (step * EIGHTH / 2, pitch, EIGHTH / 2),
                if name == "h" { 70 } else { 100 },
            );
        }
    }

    events.sort_by_key(|event| event.frame);
    events
}

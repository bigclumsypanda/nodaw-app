#![cfg(feature = "sfizz")]

use std::path::PathBuf;
use std::sync::Arc;

use nodaw_dsp::analysis::event::event_window;
use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::factories::DefaultInstrumentFactory;
use nodaw_dsp::plan::*;
use nodaw_dsp::sampler::sfizz::sfizz_layered_plan;
use nodaw_dsp::sampler::SfizzLayer;
use nodaw_dsp::traits::EngineFactories;

const SEGMENT_FRAMES: u64 = INTERNAL_SAMPLE_RATE as u64 * 2;
const HELD_FRAMES: u64 = INTERNAL_SAMPLE_RATE as u64;
const ARTICULATIONS: [&str; 3] = ["sustain", "spiccato", "pizzicato"];

fn content_root() -> PathBuf {
    if let Ok(dir) = std::env::var("NODAW_CONTENT_DIR") {
        return PathBuf::from(dir);
    }

    let home = std::env::var("HOME").unwrap_or_else(|_| ".".into());

    PathBuf::from(home).join(".cache/nodaw/content")
}

fn violin_layers(root: &std::path::Path) -> Option<Vec<(String, f32)>> {
    let text = std::fs::read_to_string(root.join("vsco-strings/pack.json")).ok()?;
    let manifest: serde_json::Value = serde_json::from_str(&text).ok()?;
    let violins = manifest["instruments"]
        .as_array()?
        .iter()
        .find(|entry| entry["id"] == "vsco-strings/violins")?;

    ARTICULATIONS
        .iter()
        .map(|name| {
            let layer = &violins["articulations"][name];

            Some((
                format!("vsco-strings/{}", layer["path"].as_str()?),
                layer["gainDb"].as_f64()? as f32,
            ))
        })
        .collect()
}

fn phrase() -> Vec<PlanEvent> {
    let mut events = Vec::new();

    for (index, _) in ARTICULATIONS.iter().enumerate() {
        let start = SEGMENT_FRAMES * index as u64;
        let id = index as u64 + 1;

        events.push(PlanEvent {
            frame: start,
            kind: PlanEventKind::NoteOn {
                track: "violins".into(),
                id,
                pitch: 69,
                velocity: 100,
                articulation: Some(Articulation::Custom(index as u8)),
                glide: false,
            },
        });
        events.push(PlanEvent {
            frame: start + HELD_FRAMES,
            kind: PlanEventKind::NoteOff {
                track: "violins".into(),
                id,
                pitch: 69,
            },
        });
    }

    events
}

fn plan(layers: &[(String, f32)]) -> RenderPlan {
    let (first, first_gain) = &layers[0];
    let further = layers[1..]
        .iter()
        .map(|(path, gain)| SfizzLayer {
            path: path.clone(),
            gain_db: gain - first_gain,
            reverse: None,
        })
        .collect();

    RenderPlan {
        version: PLAN_VERSION,
        engine: "articulations".into(),
        gen: 1,
        sample_rate: INTERNAL_SAMPLE_RATE,
        duration_frames: SEGMENT_FRAMES * ARTICULATIONS.len() as u64,
        tempo_map: TempoMap {
            bpm: 120.0,
            changes: Vec::new(),
            meters: None,
        },
        tracks: vec![TrackPlan {
            id: "violins".into(),
            instrument: sfizz_layered_plan(first.clone(), further, first_gain.min(24.0)),
            gain_db: -8.0,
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
        events: phrase(),
        automation: Vec::new(),
        dependencies: Vec::new(),
        hash: "articulations".into(),
    }
}

fn held_energy_share(segment: &[f32]) -> f32 {
    let split = HELD_FRAMES as usize / 4 * 2;
    let energy = |samples: &[f32]| samples.iter().map(|sample| sample * sample).sum::<f32>();
    let total = energy(segment).max(1.0e-12);

    energy(&segment[split..HELD_FRAMES as usize * 2]) / total
}

#[test]
fn one_violin_track_plays_three_distinct_articulations_in_one_phrase() {
    let root = content_root();
    let Some(layers) = violin_layers(&root) else {
        eprintln!(
            "skipping: vsco-strings with articulations is not installed under {}",
            root.display()
        );

        return;
    };

    let factories = EngineFactories {
        instruments: Arc::new(DefaultInstrumentFactory::exporting(Some(root.clone()))),
        effects: EngineFactories::default().effects,
    };
    let plan = plan(&layers);
    let mut engine = Engine::with_factories(&plan, OutputMode::Export, factories).expect("plan");
    let mut output = vec![0.0f32; plan.duration_frames as usize * 2];

    engine.process(&mut output);

    let segments: Vec<&[f32]> = output.chunks(SEGMENT_FRAMES as usize * 2).collect();
    let metrics: Vec<_> = segments
        .iter()
        .map(|segment| event_window(segment, INTERNAL_SAMPLE_RATE as f32))
        .collect();
    let held: Vec<f32> = segments
        .iter()
        .map(|segment| held_energy_share(segment))
        .collect();
    let centroids: Vec<f32> = metrics
        .iter()
        .map(|metric| metric.centroid_hz.expect("audible segment"))
        .collect();

    eprintln!("held energy {held:?}, centroids {centroids:?}");

    assert!(held[0] > 0.3, "sustain keeps sounding while held: {held:?}");
    assert!(
        held[1] < held[0] * 0.5 && held[2] < held[0] * 0.5,
        "spiccato and pizzicato decay before the note-off: {held:?}"
    );

    for (left, right) in [(0, 1), (0, 2), (1, 2)] {
        let ratio = centroids[left].max(centroids[right]) / centroids[left].min(centroids[right]);

        assert!(
            ratio > 1.08 || (held[left] - held[right]).abs() > 0.15,
            "segments {left} and {right} sound alike: {centroids:?} {held:?}"
        );
    }
}

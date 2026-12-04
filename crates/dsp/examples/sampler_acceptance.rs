use std::path::{Path, PathBuf};

use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::plan::*;
use nodaw_dsp::traits::EngineFactories;

fn content_root() -> PathBuf {
    if let Ok(dir) = std::env::var("NODAW_CONTENT_DIR") {
        return PathBuf::from(dir);
    }

    let home = std::env::var("HOME").unwrap_or_else(|_| ".".into());

    PathBuf::from(home).join(".cache/nodaw/content")
}

fn plan_for(kind: &str, path: &str, events: Vec<PlanEvent>) -> RenderPlan {
    let instrument = match kind {
        "sfizz" => nodaw_dsp::sampler::sfizz::sfizz_plan(path, 0.0),
        _ => nodaw_dsp::sampler::sampler_plan(path, 0.0),
    };

    RenderPlan {
        version: PLAN_VERSION,
        engine: "acceptance".into(),
        gen: 1,
        sample_rate: INTERNAL_SAMPLE_RATE,
        duration_frames: INTERNAL_SAMPLE_RATE as u64 * 8,
        tempo_map: TempoMap {
            bpm: 120.0,
            changes: Vec::new(),
            meters: None,
        },
        tracks: vec![TrackPlan {
            id: "sampler".into(),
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
        hash: "sampler-acceptance".into(),
    }
}

fn render(root: &Path, kind: &str, path: &str, events: Vec<PlanEvent>, frames: usize) -> Vec<f32> {
    use std::sync::Arc;

    use nodaw_dsp::factories::DefaultInstrumentFactory;

    let plan = plan_for(kind, path, events);
    let factories = EngineFactories {
        instruments: Arc::new(DefaultInstrumentFactory::new(Some(root.to_path_buf()))),
        effects: EngineFactories::default().effects,
    };
    let mut engine = Engine::with_factories(&plan, OutputMode::Export, factories).expect("plan");
    let mut output = vec![0.0f32; frames * 2];

    engine.process(&mut output);

    output
}

fn note_on(frame: u64, id: u64, pitch: u8, velocity: u8) -> PlanEvent {
    PlanEvent {
        frame,
        kind: PlanEventKind::NoteOn {
            track: "sampler".into(),
            id,
            pitch,
            velocity,
            articulation: None,
            glide: false,
        },
    }
}

fn note_off(frame: u64, id: u64, pitch: u8) -> PlanEvent {
    PlanEvent {
        frame,
        kind: PlanEventKind::NoteOff {
            track: "sampler".into(),
            id,
            pitch,
        },
    }
}

fn pedal(frame: u64, down: bool) -> PlanEvent {
    PlanEvent {
        frame,
        kind: PlanEventKind::Control {
            track: "sampler".into(),
            controller: 64,
            value: if down { 127 } else { 0 },
        },
    }
}

fn window(output: &[f32], from: usize, to: usize) -> &[f32] {
    &output[from * 2..to * 2]
}

fn rms(samples: &[f32]) -> f32 {
    if samples.is_empty() {
        return 0.0;
    }

    (samples.iter().map(|sample| sample * sample).sum::<f32>() / samples.len() as f32).sqrt()
}

fn peak(samples: &[f32]) -> f32 {
    samples
        .iter()
        .fold(0.0f32, |peak, sample| peak.max(sample.abs()))
}

fn accept(condition: bool, message: &str, failures: &mut Vec<String>) {
    if condition {
        println!("[acceptance] ok: {message}");
    } else {
        println!("[acceptance] FAIL: {message}");
        failures.push(message.to_string());
    }
}

#[cfg(feature = "sfizz")]
fn run(root: &Path) -> Vec<String> {
    let mut failures = Vec::new();
    let piano = "salamander/grand.sfz";
    let balafon = "vcsl-mallets/balafon.sfz";

    let chord = vec![
        note_on(0, 1, 48, 100),
        note_on(0, 2, 52, 100),
        note_on(0, 3, 55, 100),
        pedal(0, true),
        note_off(48_000, 1, 48),
        note_off(48_000, 2, 52),
        note_off(48_000, 3, 55),
        note_on(60_000, 4, 48, 90),
        note_on(60_000, 5, 52, 90),
        note_on(60_000, 6, 55, 90),
        note_off(84_000, 4, 48),
        note_off(84_000, 5, 52),
        note_off(84_000, 6, 55),
        pedal(96_000, false),
    ];
    let piano_output = render(root, "sfizz", piano, chord, 192_000);
    let held = rms(window(&piano_output, 50_000, 90_000));
    let released = rms(window(&piano_output, 150_000, 190_000));

    println!(
        "[acceptance] piano peak {:.3}, pedal-held RMS {:.4}, after release {:.4}",
        peak(&piano_output),
        held,
        released
    );
    accept(
        peak(&piano_output) > 0.02,
        "Salamander renders audio",
        &mut failures,
    );
    accept(
        held > released * 2.0,
        "sustain pedal holds the chord after note-off",
        &mut failures,
    );
    accept(
        released < held * 0.5,
        "releasing the pedal lets the piano decay (release samples included)",
        &mut failures,
    );

    let retrigger = rms(window(&piano_output, 60_500, 62_000));
    let before_retrigger = rms(window(&piano_output, 56_000, 58_000));

    accept(
        retrigger > before_retrigger * 0.5,
        "retriggering under the pedal sounds",
        &mut failures,
    );

    let mut layer_peaks = Vec::new();

    for velocity in [20u8, 70, 120] {
        let output = render(
            root,
            "sfizz",
            balafon,
            vec![note_on(0, 1, 65, velocity)],
            24_000,
        );
        let level = peak(&output);

        println!("[acceptance] balafon F4 velocity {velocity}: peak {level:.5}");
        layer_peaks.push(level);
    }

    accept(
        layer_peaks[0] > 0.0005
            && layer_peaks[1] > layer_peaks[0] * 1.5
            && layer_peaks[2] > layer_peaks[1],
        "balafon velocity layers are distinct and audible",
        &mut failures,
    );

    let mut keys_ok = true;

    for pitch in [49u8, 53, 60, 65, 72, 77] {
        let output = render(
            root,
            "sfizz",
            balafon,
            vec![note_on(0, 1, pitch, 100)],
            12_000,
        );

        if peak(&output) < 0.01 {
            keys_ok = false;
            println!("[acceptance] balafon key {pitch} is silent");
        }
    }

    accept(
        keys_ok,
        "balafon plays across its mapped key range",
        &mut failures,
    );

    let mut shifts_ok = true;

    for pitch in [55u8, 62, 67, 70, 75] {
        let output = render(
            root,
            "sfizz",
            balafon,
            vec![note_on(0, 1, pitch, 100)],
            12_000,
        );

        if peak(&output) < 0.01 {
            shifts_ok = false;
            println!("[acceptance] balafon pitch-shifted key {pitch} is silent");
        }
    }

    accept(
        shifts_ok,
        "balafon pitch-shifts between the mapped zones",
        &mut failures,
    );

    let single = peak(&render(
        root,
        "sfizz",
        piano,
        vec![note_on(0, 1, 60, 100)],
        48_000,
    ));
    let mut chord_events = Vec::new();

    for index in 0..16u64 {
        chord_events.push(note_on(0, index + 1, 48 + (index as u8) * 2, 100));
    }

    for index in 0..16u64 {
        chord_events.push(note_off(24_000, index + 1, 48 + (index as u8) * 2));
    }

    let chord = peak(&render(root, "sfizz", piano, chord_events, 48_000));

    println!("[acceptance] piano single peak {single:.3}, 16-note chord peak {chord:.3}");
    accept(
        chord > single * 2.0,
        "16 voices sound together (polyphony)",
        &mut failures,
    );

    let memory = resident_memory_bytes();

    if let Some(bytes) = memory {
        println!(
            "[acceptance] resident memory after the piano renders: {:.0} MB",
            bytes as f64 / (1024.0 * 1024.0)
        );
        accept(
            bytes < 2 * 1024 * 1024 * 1024,
            "resident memory stays under 2 GB with Salamander preloaded",
            &mut failures,
        );
    }

    failures
}

fn resident_memory_bytes() -> Option<u64> {
    let status = std::fs::read_to_string("/proc/self/status").ok()?;
    let line = status.lines().find(|line| line.starts_with("VmRSS:"))?;
    let kilobytes: u64 = line.split_whitespace().nth(1)?.parse().ok()?;

    Some(kilobytes * 1024)
}

#[cfg(not(feature = "sfizz"))]
fn run(_root: &Path) -> Vec<String> {
    println!("[acceptance] sfizz support is not compiled in; rebuild with the `sfizz` feature");

    Vec::new()
}

fn main() {
    let root = content_root();
    let piano = root.join("salamander/grand.sfz");
    let balafon = root.join("vcsl-mallets/balafon.sfz");

    if !piano.exists() || !balafon.exists() {
        println!(
            "[acceptance] sampler content missing under {}; run `pnpm content:fetch --only salamander,vcsl-mallets`",
            root.display()
        );

        return;
    }

    let failures = run(root.as_path());

    if failures.is_empty() {
        println!("[acceptance] all sampler acceptance checks passed");
    } else {
        eprintln!("[acceptance] {} checks failed", failures.len());
        std::process::exit(1);
    }
}

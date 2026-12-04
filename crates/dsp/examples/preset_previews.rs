use std::path::PathBuf;

use nodaw_dsp::analysis::loudness;
use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::export::encode_wav_16;
use nodaw_dsp::plan::{PlanEvent, PlanEventKind, RenderPlan};

#[derive(serde::Deserialize)]
struct Fixture {
    presets: Vec<Entry>,
}

#[derive(serde::Deserialize)]
struct Entry {
    id: String,
    role: String,
    plan: RenderPlan,
}

struct Options {
    out: PathBuf,
    only: Vec<String>,
    seconds: f32,
}

fn parse_options() -> Options {
    let mut out = PathBuf::from("target/preset-previews");
    let mut only = Vec::new();
    let mut seconds = 5.0f32;
    let mut args = std::env::args().skip(1);

    while let Some(argument) = args.next() {
        match argument.as_str() {
            "--out" => {
                if let Some(value) = args.next() {
                    out = PathBuf::from(value);
                }
            }
            "--preset" => {
                if let Some(value) = args.next() {
                    only.push(value);
                }
            }
            "--ab" => {
                if let (Some(left), Some(right)) = (args.next(), args.next()) {
                    only.push(left);
                    only.push(right);
                }
            }
            "--seconds" => {
                if let Some(value) = args.next() {
                    seconds = value.parse().unwrap_or(5.0);
                }
            }
            _ => {}
        }
    }

    Options {
        out,
        only,
        seconds: seconds.clamp(1.0, 30.0),
    }
}

fn preview_events(track: &str, seconds: f32) -> Vec<PlanEvent> {
    let mut events = Vec::new();
    let mut note = |frame: u64, id: u64, pitch: u8, on: bool| {
        events.push(PlanEvent {
            frame,
            kind: if on {
                PlanEventKind::NoteOn {
                    track: track.to_owned(),
                    id,
                    pitch,
                    velocity: 100,
                    articulation: None,
                    glide: false,
                }
            } else {
                PlanEventKind::NoteOff {
                    track: track.to_owned(),
                    id,
                    pitch,
                }
            },
        });
    };

    for (index, pitch) in [60u8, 64, 67, 72].iter().enumerate() {
        let frame = index as u64 * 24_000;
        let id = index as u64 + 1;

        note(frame, id, *pitch, true);
        note(frame + 22_000, id, *pitch, false);
    }

    let chord_frame = 96_000u64;
    let end = (seconds * 48_000.0) as u64;
    let release = end.saturating_sub(1_000).max(chord_frame + 1_000);

    for (index, pitch) in [60u8, 64, 67, 72].iter().enumerate() {
        note(chord_frame, index as u64 + 10, *pitch, true);
    }

    for (index, pitch) in [60u8, 64, 67, 72].iter().enumerate() {
        note(release, index as u64 + 10, *pitch, false);
    }

    events
}

fn preview_plan(entry: &Entry, seconds: f32) -> RenderPlan {
    let mut plan = entry.plan.clone();
    let track = plan
        .tracks
        .first()
        .map(|track| track.id.clone())
        .unwrap_or_else(|| "t".into());

    plan.duration_frames = (seconds * 48_000.0) as u64;
    plan.events = preview_events(&track, seconds);

    plan
}

fn safe_name(id: &str) -> String {
    id.chars()
        .map(|character| {
            if character.is_ascii_alphanumeric() || character == '-' {
                character
            } else {
                '_'
            }
        })
        .collect()
}

fn main() {
    let options = parse_options();
    let fixture: Fixture = serde_json::from_str(include_str!(
        "../../../tests/Application/Audio/Config/preset-plans.fixture.json"
    ))
    .expect("preset fixture parses");
    let selected: Vec<&Entry> = fixture
        .presets
        .iter()
        .filter(|entry| options.only.is_empty() || options.only.iter().any(|id| id == &entry.id))
        .collect();

    if selected.is_empty() {
        eprintln!("[previews] no preset matched; the fixture holds:");
        for entry in &fixture.presets {
            eprintln!("  {}", entry.id);
        }

        std::process::exit(1);
    }

    std::fs::create_dir_all(&options.out).expect("preview directory");

    for entry in selected {
        let plan = preview_plan(entry, options.seconds);
        let frames = plan.duration_frames as usize;
        let mut engine = Engine::new(&plan, OutputMode::Export).expect("preset plan");
        let mut output = vec![0.0f32; frames * 2];

        engine.process(&mut output);

        let path = options.out.join(format!("{}.wav", safe_name(&entry.id)));

        std::fs::write(&path, encode_wav_16(&output, 48_000, None)).expect("preview wav");

        let peak = output
            .iter()
            .fold(0.0f32, |peak, sample| peak.max(sample.abs()));
        let peak_db = 20.0 * peak.max(1.0e-9).log10();
        let lufs = loudness::measure(&output, 48_000.0)
            .integrated_lufs
            .unwrap_or(f32::NAN);

        println!(
            "[previews] {:<28} {:<6} {peak_db:>7.1} dBFS {lufs:>7.1} LUFS  {}",
            entry.id,
            entry.role,
            path.display()
        );
    }
}

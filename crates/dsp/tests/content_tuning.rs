use std::path::{Path, PathBuf};
use std::sync::Arc;

use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::factories::DefaultInstrumentFactory;
use nodaw_dsp::plan::*;
use nodaw_dsp::sampler::sfizz::sfizz_plan;
use nodaw_dsp::traits::EngineFactories;

const RATE: f32 = INTERNAL_SAMPLE_RATE as f32;
const WINDOW_START: usize = 4_800;
const WINDOW_FRAMES: usize = 19_200;
const NOTE_FRAMES: u64 = 36_000;
const TAKE_FRAMES: u64 = NOTE_FRAMES + 24_000;
const MAX_MEDIAN_CENTS: f64 = 10.0;
const MAX_BEST_TAKE_CENTS: f64 = 15.0;
const MAX_MEDIAN_TAKE_CENTS: f64 = 50.0;
const TAKES: usize = 5;
const KEYS_PER_LOAD: usize = 12;
const LOW_STRING_NOTE: u8 = 45;
const OCTAVE_LOW_RATIO: f64 = 3.0;
const PACKS: [&str; 30] = [
    "emily-guitar",
    "green-guitar",
    "black-guitar",
    "shiny-guitar",
    "unreal-guitar",
    "growly-bass",
    "blue-bass",
    "big-little-bass",
    "pasta-bass",
    "swag-bass",
    "fashion-bass",
    "meat-bass",
    "sneaky-bass",
    "bigcat-cello",
    "mtg-sax",
    "weresax",
    "bear-sax",
    "war-tuba",
    "ixox-flute",
    "sullivan-epianos",
    "vcsl-mallets",
    "vcsl-keys",
    "vcsl-winds",
    "vcsl-plucked",
    "ganjo",
    "freepats-guitar",
    "martin-guitar",
    "philharmonia-plucked",
    "headroom-piano",
    "osiris-piano",
];
const STRETCHED_PIANOS: [&str; 4] = [
    "headroom-piano/grand",
    "headroom-piano/intimate",
    "osiris-piano/natural",
    "osiris-piano/warm",
];
const OCTAVE_CHECK_TOP: u8 = 96;

fn stretch_cents(id: &str, pitch: u8) -> f64 {
    if !STRETCHED_PIANOS.contains(&id) {
        return 0.0;
    }

    let distance = f64::from(pitch) - 60.0;
    let span = if distance >= 0.0 { 48.0 } else { 39.0 };
    let edge = if distance >= 0.0 { 30.0 } else { -20.0 };

    edge * (distance / span).powi(2)
}

const UNTUNED: [(&str, [u8; 2], &str); 5] = [
    (
        "vcsl-mallets/balafon",
        [60, 91],
        "West African balafon in its own tuning",
    ),
    (
        "vcsl-mallets/balafon-soft",
        [60, 91],
        "West African balafon in its own tuning",
    ),
    (
        "vcsl-mallets/kalimba",
        [43, 98],
        "Tanzanian kalimba in its traditional tuning",
    ),
    (
        "vcsl-mallets/mbira",
        [46, 86],
        "mbira dzaVadzimu in Nyamaropa tuning",
    ),
    (
        "vcsl-winds/didgeridoo",
        [60, 71],
        "one unpitched phrase per key",
    ),
];

fn content_root() -> PathBuf {
    if let Ok(dir) = std::env::var("NODAW_CONTENT_DIR") {
        return PathBuf::from(dir);
    }

    let home = std::env::var("HOME").unwrap_or_else(|_| ".".into());

    PathBuf::from(home).join(".cache/nodaw/content")
}

fn instruments(root: &Path, pack: &str) -> Vec<(String, String, [u8; 2])> {
    let Ok(text) = std::fs::read_to_string(root.join(pack).join("pack.json")) else {
        return Vec::new();
    };
    let manifest: serde_json::Value = serde_json::from_str(&text).expect("manifest");
    let mut seen = Vec::new();
    let mut found = Vec::new();

    for entry in manifest["instruments"].as_array().expect("instruments") {
        let path = entry["path"].as_str().expect("path").to_owned();
        let Some(range) = entry["playableRange"].as_array() else {
            continue;
        };

        if seen.contains(&path) {
            continue;
        }

        seen.push(path.clone());
        found.push((
            entry["id"].as_str().expect("id").to_owned(),
            format!("{pack}/{path}"),
            [
                range[0].as_u64().expect("low") as u8,
                range[1].as_u64().expect("high") as u8,
            ],
        ));
    }

    found
}

fn render_takes(root: &Path, path: &str, pitches: &[u8]) -> Vec<Vec<Vec<f32>>> {
    let hits = TAKES * pitches.len();
    let frames = TAKE_FRAMES * hits as u64;
    let mut events = Vec::new();

    for (hit, pitch) in pitches
        .iter()
        .flat_map(|pitch| std::iter::repeat_n(*pitch, TAKES))
        .enumerate()
    {
        let take = hit as u64;
        let start = take * TAKE_FRAMES;

        events.push(PlanEvent {
            frame: start,
            kind: PlanEventKind::NoteOn {
                track: "string".into(),
                id: take + 1,
                pitch,
                velocity: 100,
                articulation: None,
                glide: false,
            },
        });
        events.push(PlanEvent {
            frame: start + NOTE_FRAMES - 2_400,
            kind: PlanEventKind::NoteOff {
                track: "string".into(),
                id: take + 1,
                pitch,
            },
        });
    }

    let plan = RenderPlan {
        version: PLAN_VERSION,
        engine: "content-tuning".into(),
        gen: 1,
        sample_rate: INTERNAL_SAMPLE_RATE,
        duration_frames: frames,
        tempo_map: TempoMap {
            bpm: 120.0,
            changes: Vec::new(),
            meters: None,
        },
        tracks: vec![TrackPlan {
            id: "string".into(),
            instrument: sfizz_plan(path, 12.0),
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
        hash: format!("tuning-{path}-{pitches:?}"),
    };
    let factories = EngineFactories {
        // Offline factory: the live one streams samples in the background, and a take could run past its preload into silence.
        instruments: Arc::new(DefaultInstrumentFactory::exporting(Some(
            root.to_path_buf(),
        ))),
        effects: EngineFactories::default().effects,
    };
    let mut engine = Engine::with_factories(&plan, OutputMode::Export, factories).expect("plan");
    let mut output = vec![0.0f32; frames as usize * 2];
    let key_samples = TAKES * TAKE_FRAMES as usize * 2;

    // A seek per key stops the last key's voices and restarts the synth's random stream, as a fresh load would.
    for (key, chunk) in output.chunks_mut(key_samples).enumerate() {
        engine.seek((key * TAKES) as u64 * TAKE_FRAMES);
        engine.process(chunk);
    }

    let mut takes = (0..hits).map(|hit| {
        output
            .chunks_exact(2)
            .skip(hit * TAKE_FRAMES as usize + WINDOW_START)
            .take(WINDOW_FRAMES)
            .map(|frame| frame[0] + frame[1])
            .collect::<Vec<f32>>()
    });

    pitches
        .iter()
        .map(|_| takes.by_ref().take(TAKES).collect())
        .collect()
}

fn hann(samples: &[f32]) -> Vec<f64> {
    let count = samples.len() as f64;

    samples
        .iter()
        .enumerate()
        .map(|(index, sample)| {
            let window = 0.5 - 0.5 * (core::f64::consts::TAU * index as f64 / count).cos();

            *sample as f64 * window
        })
        .collect()
}

fn goertzel(windowed: &[f64], frequency: f64) -> f64 {
    let coefficient = 2.0 * (core::f64::consts::TAU * frequency / RATE as f64).cos();
    let (mut s1, mut s2) = (0.0f64, 0.0f64);

    for sample in windowed {
        let s0 = sample + coefficient * s1 - s2;

        s2 = s1;
        s1 = s0;
    }

    (s1 * s1 + s2 * s2 - coefficient * s1 * s2).max(0.0).sqrt()
}

fn harmonics(samples: &[f64], fundamental: f64, ks: &[u32]) -> f64 {
    ks.iter()
        .map(|k| fundamental * *k as f64)
        .filter(|frequency| *frequency < RATE as f64 / 2.0 - 500.0)
        .map(|frequency| goertzel(samples, frequency).powi(2))
        .sum()
}

fn cents_offset(samples: &[f64], expected: f64, pitch: u8) -> f64 {
    let partials: &[u32] = if pitch < LOW_STRING_NOTE {
        &[2, 3, 4]
    } else {
        &[1, 2]
    };
    let mut best = (0.0f64, f64::MIN);

    for step in -300i32..=300 {
        let cents = step as f64 * 0.5;
        let fundamental = expected * 2f64.powf(cents / 1200.0);
        let energy = harmonics(samples, fundamental, partials);

        if energy > best.1 {
            best = (cents, energy);
        }
    }

    best.0
}

fn octave_low(samples: &[f64], expected: f64) -> bool {
    let series = harmonics(samples, expected, &[1, 2, 3, 4, 5, 6]);
    let sub_odd = harmonics(samples, expected / 2.0, &[1, 3, 5, 7, 9, 11]);

    sub_odd > series * OCTAVE_LOW_RATIO
}

struct NoteMeasure {
    pitch: u8,
    takes: Vec<f64>,
    octave_low: bool,
}

fn measure_notes(root: &Path, (id, path): (&str, &str), pitches: &[u8]) -> Vec<NoteMeasure> {
    render_takes(root, path, pitches)
        .into_iter()
        .zip(pitches)
        .map(|(takes, pitch)| measure_note(id, *pitch, takes))
        .collect()
}

fn measure_note(id: &str, pitch: u8, rendered: Vec<Vec<f32>>) -> NoteMeasure {
    let reference = 69.0 - stretch_cents(id, pitch) / 100.0;
    let expected = 440.0 * 2f64.powf((pitch as f64 - reference) / 12.0);
    let mut takes = Vec::new();
    let mut octave_low_takes = 0;

    for samples in rendered {
        let level = samples
            .iter()
            .fold(0.0f32, |peak, sample| peak.max(sample.abs()));

        if level < 1.0e-3 {
            continue;
        }

        let windowed = hann(&samples);

        takes.push(cents_offset(&windowed, expected, pitch));
        octave_low_takes +=
            usize::from(pitch <= OCTAVE_CHECK_TOP && octave_low(&windowed, expected));
    }

    takes.sort_by(|left, right| left.abs().total_cmp(&right.abs()));

    NoteMeasure {
        pitch,
        octave_low: !takes.is_empty() && octave_low_takes == takes.len(),
        takes,
    }
}

fn judge(id: &str, notes: &[NoteMeasure]) -> (usize, Vec<String>) {
    let mut failures = Vec::new();
    let mut deviations = Vec::new();

    for note in notes {
        let pitch = note.pitch;

        let Some(best) = note.takes.first() else {
            failures.push(format!("{id} note {pitch}: silent"));
            continue;
        };

        let median = note.takes[note.takes.len() / 2];

        deviations.push(median.abs());

        if note.octave_low {
            failures.push(format!("{id} note {pitch}: sounds an octave low"));
        } else if best.abs() > MAX_BEST_TAKE_CENTS || median.abs() > MAX_MEDIAN_TAKE_CENTS {
            failures.push(format!(
                "{id} note {pitch}: best take {best:+.1} cents, median take {median:+.1} cents"
            ));
        }
    }

    deviations.sort_by(f64::total_cmp);

    let middle = deviations.len() / 2;
    let median = match deviations.len() {
        0 => 0.0,
        count if count % 2 == 0 => (deviations[middle - 1] + deviations[middle]) / 2.0,
        _ => deviations[middle],
    };
    if median > MAX_MEDIAN_CENTS {
        failures.push(format!("{id}: median deviation {median:.1} cents"));
    }

    (deviations.len(), failures)
}

fn summary_row(id: &str, notes: &[NoteMeasure]) -> (String, Vec<String>) {
    let mut medians: Vec<f64> = notes
        .iter()
        .filter_map(|note| note.takes.get(note.takes.len() / 2))
        .map(|cents| cents.abs())
        .collect();
    let worst_best = notes
        .iter()
        .filter_map(|note| note.takes.first())
        .map(|cents| cents.abs())
        .fold(0.0f64, f64::max);
    let worst_median = medians.iter().copied().fold(0.0f64, f64::max);
    let mut exceptions = Vec::new();

    for note in notes {
        match note.takes.first() {
            None => exceptions.push(format!("{id} key {}: silent", note.pitch)),
            Some(best) => {
                let median = note.takes[note.takes.len() / 2];

                if best.abs() > 10.0 || median.abs() > 10.0 || note.octave_low {
                    exceptions.push(format!(
                        "{id} key {}: median take {median:+.1}, best take {best:+.1}{}",
                        note.pitch,
                        if note.octave_low { ", octave low" } else { "" }
                    ));
                }
            }
        }
    }

    medians.sort_by(f64::total_cmp);

    let median = medians.get(medians.len() / 2).copied().unwrap_or(0.0);
    let within = notes
        .iter()
        .filter(|note| note.takes.first().is_some_and(|best| best.abs() <= 10.0))
        .count();

    (
        format!(
            "| {id} | {} | {within} | {median:.1} | {worst_best:.1} | {worst_median:.1} |\n",
            notes.len()
        ),
        exceptions,
    )
}

fn report(
    root: &Path,
    instruments: &[(String, String, [u8; 2])],
    measured: &[Vec<NoteMeasure>],
) -> String {
    let mut text = format!("# Recorded string tuning\n\nContent root: `{}`. {TAKES} takes per key; cents per key as median take / best take.\n\n| pack | version | pack.json bytes |\n|---|---|---|\n", root.display());

    for pack in PACKS {
        let path = root.join(pack).join("pack.json");
        let Ok(manifest) = std::fs::read_to_string(&path) else {
            continue;
        };
        let version = serde_json::from_str::<serde_json::Value>(&manifest)
            .ok()
            .and_then(|value| value["version"].as_str().map(str::to_owned))
            .unwrap_or_default();

        text.push_str(&format!("| {pack} | {version} | {} |\n", manifest.len()));
    }

    text.push_str("\n## Summary\n\n| instrument | keys | best take within ±10 | instrument median | worst best take | worst median take |\n|---|---|---|---|---|---|\n");

    let mut exceptions = Vec::new();

    for ((id, _, _), notes) in instruments.iter().zip(measured) {
        let (row, found) = summary_row(id, notes);

        text.push_str(&row);
        exceptions.extend(found);
    }

    let keys: usize = measured.iter().map(Vec::len).sum();

    text.push_str(&format!(
        "\n{keys} keys; {} keys with a take or median beyond ±10 cents:\n\n",
        exceptions.len()
    ));

    for exception in &exceptions {
        text.push_str(&format!("- {exception}\n"));
    }

    for ((id, _, _), notes) in instruments.iter().zip(measured) {
        text.push_str(&format!(
            "\n## {id}\n\n| key | median | best | note | takes (sorted by deviation) |\n|---|---|---|---|---|\n"
        ));

        for note in notes {
            let (median, best) = match note.takes.first() {
                Some(best) => (
                    format!("{:+.1}", note.takes[note.takes.len() / 2]),
                    format!("{best:+.1}"),
                ),
                None => ("—".into(), "—".into()),
            };
            let flag = if note.takes.is_empty() {
                "silent"
            } else if note.octave_low {
                "octave low"
            } else {
                ""
            };

            let takes: Vec<String> = note
                .takes
                .iter()
                .map(|cents| format!("{cents:+.0}"))
                .collect();

            text.push_str(&format!(
                "| {} | {median} | {best} | {flag} | {} |\n",
                note.pitch,
                takes.join(" ")
            ));
        }
    }

    text
}

#[test]
fn recorded_strings_sound_at_their_midi_pitch() {
    let root = content_root();
    let only = std::env::var("NODAW_TUNING_ONLY").unwrap_or_default();
    let instruments: Vec<_> = PACKS
        .iter()
        .flat_map(|pack| instruments(&root, pack))
        .filter(|(id, _, _)| id.starts_with(&only))
        .collect();
    let jobs: Vec<(usize, Vec<u8>)> = instruments
        .iter()
        .enumerate()
        .flat_map(|(index, (_, _, [low, high]))| {
            let keys: Vec<u8> = (*low..=*high).collect();

            keys.chunks(KEYS_PER_LOAD)
                .map(|chunk| (index, chunk.to_vec()))
                .collect::<Vec<_>>()
        })
        .collect();
    let notes = nodaw_dsp::testing::parallel_map(&jobs, |(index, pitches)| {
        measure_notes(
            &root,
            (&instruments[*index].0, &instruments[*index].1),
            pitches,
        )
    });
    let mut measured: Vec<Vec<NoteMeasure>> = instruments.iter().map(|_| Vec::new()).collect();

    for ((index, _), notes) in jobs.iter().zip(notes) {
        measured[*index].extend(notes);
    }

    if let Ok(path) = std::env::var("NODAW_TUNING_REPORT") {
        std::fs::write(path, report(&root, &instruments, &measured)).expect("tuning report");
    }

    let mut checked = 0;
    let mut failures = Vec::new();

    for ((id, _, _), notes) in instruments.iter().zip(&measured) {
        let (count, problems) = judge(id, notes);

        checked += count;
        failures.extend(problems);
    }

    if checked == 0 {
        eprintln!("content_tuning: no string packs installed, skipped");
        return;
    }

    assert!(
        failures.is_empty(),
        "{} of {checked} keys off pitch:\n{}",
        failures.len(),
        failures.join("\n")
    );
}

fn mapped_keys(text: &str) -> std::collections::BTreeSet<u8> {
    let mut keys = std::collections::BTreeSet::new();

    for region in text.split("<region>").skip(1) {
        let body = region.split('<').next().unwrap_or_default();
        let value = |name: &str| {
            body.split_whitespace().find_map(|token| {
                token
                    .strip_prefix(name)?
                    .strip_prefix('=')?
                    .parse::<u8>()
                    .ok()
            })
        };

        match (value("lokey"), value("hikey"), value("key")) {
            (Some(low), Some(high), _) => keys.extend(low..=high),
            (_, _, Some(key)) => {
                keys.insert(key);
            }
            _ => {}
        }
    }

    keys
}

#[test]
fn every_pitched_instrument_is_judged_or_listed_as_untuned() {
    let root = content_root();
    let mut problems = Vec::new();
    let mut seen = 0;

    for pack in PACKS {
        let Ok(text) = std::fs::read_to_string(root.join(pack).join("pack.json")) else {
            continue;
        };
        let manifest: serde_json::Value = serde_json::from_str(&text).expect("manifest");

        for entry in manifest["instruments"].as_array().expect("instruments") {
            let id = entry["id"].as_str().expect("id");
            let ranged = entry["playableRange"].is_array();
            let untuned = UNTUNED.iter().any(|(name, _, _)| *name == id);

            seen += 1;

            if ranged == untuned {
                problems.push(format!(
                    "{id}: needs either a playableRange or an UNTUNED entry (not both)"
                ));
            }
        }
    }

    if seen == 0 {
        eprintln!("content_tuning: no packs installed, skipped");
        return;
    }

    assert!(problems.is_empty(), "{}", problems.join("\n"));
}

#[test]
fn untuned_instruments_sound_on_every_mapped_key() {
    let root = content_root();
    let mut jobs = Vec::new();

    for (id, [low, high], _) in UNTUNED {
        let (pack, slug) = id.split_once('/').expect("pack/instrument");
        let path = format!("{pack}/{slug}.sfz");
        let Ok(text) = std::fs::read_to_string(root.join(&path)) else {
            continue;
        };
        let keys = mapped_keys(&text);

        assert!(!keys.is_empty(), "{id}: its SFZ maps no keys");
        assert!(
            keys.iter().all(|key| (low..=high).contains(key)),
            "{id}: maps keys outside {low}..{high}: {keys:?}"
        );

        jobs.extend(keys.into_iter().map(|key| (id, path.clone(), key)));
    }

    eprintln!(
        "content_tuning: {} mapped keys of untuned instruments",
        jobs.len()
    );

    let silent: Vec<String> = nodaw_dsp::testing::parallel_map(&jobs, |(id, path, key)| {
        let sounds = render_takes(&root, path, &[*key])[0].iter().any(|take| {
            take.iter()
                .fold(0.0f32, |peak, sample| peak.max(sample.abs()))
                >= 1.0e-3
        });

        (!sounds).then(|| format!("{id} key {key} is silent"))
    })
    .into_iter()
    .flatten()
    .collect();

    assert!(silent.is_empty(), "{}", silent.join("\n"));
}

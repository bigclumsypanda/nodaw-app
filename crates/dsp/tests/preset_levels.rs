use std::collections::BTreeMap;

use nodaw_dsp::analysis::loudness;
use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::plan::{PlanEvent, PlanEventKind, RenderPlan};

#[derive(serde::Deserialize)]
struct Fixture {
    roles: BTreeMap<String, RoleTarget>,
    presets: Vec<Entry>,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct RoleTarget {
    target_lufs: f32,
    spread_lu: f32,
    peak_window_db: [f32; 2],
}

#[derive(serde::Deserialize)]
struct Entry {
    id: String,
    role: String,
    plan: RenderPlan,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
enum Phrase {
    Low,
    High,
}

const PHRASE_FRAMES: u64 = 192_000;
const LUFS_WINDOW: f32 = 5.0;
const TARGET_WINDOW: f32 = 2.5;
const TRUE_PEAK_CEILING_DB: f32 = -2.0;
const TRUE_PEAK_SLACK_DB: f32 = 0.1;
const SAMPLE_PEAK_CEILING: f32 = 0.9;

fn note(track: &str, frame: u64, id: u64, pitch: u8, on: bool) -> PlanEvent {
    PlanEvent {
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
    }
}

fn phrase_plan(entry: &Entry, phrase: Phrase) -> RenderPlan {
    let mut plan = entry.plan.clone();
    let track = plan
        .tracks
        .first()
        .map(|track| track.id.clone())
        .unwrap_or_else(|| "t".into());
    if entry.id.starts_with("drum/") {
        plan.duration_frames = PHRASE_FRAMES;
        plan.events = groove(&track);

        return plan;
    }

    let notes: [u8; 4] = match phrase {
        Phrase::Low => [60, 64, 67, 72],
        Phrase::High => [74, 77, 81, 86],
    };
    let chord: [u8; 3] = match phrase {
        Phrase::Low => [60, 64, 67],
        Phrase::High => [74, 77, 81],
    };
    let mut events = Vec::new();

    for (index, pitch) in notes.iter().enumerate() {
        let frame = index as u64 * 24_000;
        let id = index as u64 + 1;

        events.push(note(&track, frame, id, *pitch, true));
        events.push(note(&track, frame + 22_000, id, *pitch, false));
    }

    for (index, pitch) in chord.iter().enumerate() {
        events.push(note(&track, 96_000, index as u64 + 10, *pitch, true));
    }

    for (index, pitch) in chord.iter().enumerate() {
        events.push(note(&track, 190_000, index as u64 + 10, *pitch, false));
    }

    plan.duration_frames = PHRASE_FRAMES;
    plan.events = events;

    plan
}

fn groove(track: &str) -> Vec<PlanEvent> {
    let mut events = Vec::new();
    let beat = 24_000u64;

    for step in 0..16u64 {
        let frame = step * beat / 2;
        let id = step * 3 + 1;

        events.push(note(track, frame, id, 42, true));
        events.push(note(track, frame + 4_000, id, 42, false));

        if step % 2 == 0 {
            let pitch = if (step / 2) % 2 == 0 { 36 } else { 38 };

            events.push(note(track, frame, id + 1, pitch, true));
            events.push(note(track, frame + 8_000, id + 1, pitch, false));
        }
    }

    events.sort_by_key(|event| event.frame);

    events
}

fn db(value: f32) -> f32 {
    if value <= 1.0e-9 {
        return -120.0;
    }

    20.0 * libm::log10f(value)
}

fn median(values: &mut [f32]) -> f32 {
    values.sort_by(|left, right| left.partial_cmp(right).unwrap_or(std::cmp::Ordering::Equal));

    values[values.len() / 2]
}

#[test]
fn curated_presets_share_their_role_loudness() {
    let fixture: Fixture = serde_json::from_str(include_str!(
        "../../../tests/Application/Audio/Config/preset-plans.fixture.json"
    ))
    .expect("preset fixture parses");

    struct Row {
        id: String,
        role: String,
        phrase: Phrase,
        lufs: f32,
        true_peak_db: f32,
        sample_peak: f32,
    }

    let jobs: Vec<_> = fixture
        .presets
        .iter()
        .flat_map(|entry| [Phrase::Low, Phrase::High].map(|phrase| (entry, phrase)))
        .collect();
    let rows = nodaw_dsp::testing::parallel_map(&jobs, |(entry, phrase)| {
        let plan = phrase_plan(entry, *phrase);
        let mut engine = Engine::new(&plan, OutputMode::Export).expect("preset plan");
        let mut output = vec![0.0f32; PHRASE_FRAMES as usize * 2];

        engine.process(&mut output);

        let metrics = loudness::measure(&output, 48_000.0);

        Row {
            id: entry.id.clone(),
            role: entry.role.clone(),
            phrase: *phrase,
            lufs: metrics.integrated_lufs.unwrap_or(f32::NAN),
            true_peak_db: db(metrics.true_peak),
            sample_peak: metrics.sample_peak,
        }
    });

    let mut peak_rows = Vec::new();

    for entry in &fixture.presets {
        let plan = &entry.plan;
        let mut engine = Engine::new(plan, OutputMode::Export).expect("preset plan");
        let mut output = vec![0.0f32; 48_000 * 2];

        engine.process(&mut output);

        let peak = output
            .iter()
            .fold(0.0f32, |peak, sample| peak.max(sample.abs()));

        peak_rows.push((entry.id.clone(), entry.role.clone(), db(peak)));
    }

    let mut medians: BTreeMap<(&str, Phrase), f32> = BTreeMap::new();

    for role in rows
        .iter()
        .map(|row| row.role.as_str())
        .collect::<std::collections::BTreeSet<_>>()
    {
        for phrase in [Phrase::Low, Phrase::High] {
            let mut values: Vec<f32> = rows
                .iter()
                .filter(|row| row.role == role && row.phrase == phrase && row.lufs.is_finite())
                .map(|row| row.lufs)
                .collect();

            if !values.is_empty() {
                medians.insert((role, phrase), median(&mut values));
            }
        }
    }

    let mut failures = Vec::new();

    for row in &rows {
        let median = medians
            .get(&(row.role.as_str(), row.phrase))
            .copied()
            .unwrap_or(f32::NAN);

        if !row.lufs.is_finite() || row.lufs < -60.0 {
            failures.push(format!("{}: silent render", row.id));

            continue;
        }

        if row.true_peak_db > TRUE_PEAK_CEILING_DB + TRUE_PEAK_SLACK_DB {
            failures.push(format!(
                "{} ({:?}): true peak {:.1} dBTP above {TRUE_PEAK_CEILING_DB}",
                row.id, row.phrase, row.true_peak_db
            ));
        }

        if row.sample_peak > SAMPLE_PEAK_CEILING {
            failures.push(format!(
                "{} ({:?}): sample peak {:.3} at the safety ceiling",
                row.id, row.phrase, row.sample_peak
            ));
        }

        let spread = fixture
            .roles
            .get(&row.role)
            .map(|target| target.spread_lu)
            .unwrap_or(LUFS_WINDOW);

        if (row.lufs - median).abs() > spread {
            failures.push(format!(
                "{} ({}): {:.1} LUFS vs role median {median:.1} (spread ±{spread:.0})",
                row.id, row.role, row.lufs
            ));
        }
    }

    for ((role, phrase), median) in &medians {
        if *phrase != Phrase::Low {
            continue;
        }

        let Some(target) = fixture.roles.get(*role) else {
            failures.push(format!("{role}: no documented role target in the fixture"));

            continue;
        };

        if (median - target.target_lufs).abs() > TARGET_WINDOW {
            failures.push(format!(
                "{role} ({phrase:?}): median {median:.1} LUFS misses the documented target {:.1}",
                target.target_lufs
            ));
        }
    }

    for row in rows.iter().filter(|row| row.phrase == Phrase::Low) {
        let Some(high) = rows
            .iter()
            .find(|candidate| candidate.id == row.id && candidate.phrase == Phrase::High)
        else {
            continue;
        };
        let peak_db = peak_rows
            .iter()
            .find(|(id, _, _)| *id == row.id)
            .map(|(_, _, peak)| *peak)
            .unwrap_or(f32::NAN);
        let window = fixture
            .roles
            .get(&row.role)
            .map(|target| target.peak_window_db)
            .unwrap_or([-120.0, 0.0]);

        println!(
            "[nodaw] preset level {:<28} {:<6} low {:.1} / high {:.1} LUFS (Δ{:+.1})  peaks {:.1}/{:.1} dBTP  single {peak_db:.1} (window {:.1}..{:.1})",
            row.id,
            row.role,
            row.lufs,
            high.lufs,
            high.lufs - row.lufs,
            row.true_peak_db,
            high.true_peak_db,
            window[0],
            window[1],
        );
    }

    assert!(
        failures.is_empty(),
        "gain staging out of window:\n{}",
        failures.join("\n")
    );
}

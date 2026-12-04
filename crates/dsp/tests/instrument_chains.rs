use std::path::{Path, PathBuf};
use std::sync::Arc;

use nodaw_dsp::analysis::{loudness, spectrum};
use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::factories::DefaultInstrumentFactory;
use nodaw_dsp::instruments::{
    test_instrument_plan, EnvelopeParams, FilterKind, FilterParams, TEST_SINE,
};
use nodaw_dsp::plan::*;
use nodaw_dsp::sampler::sfizz::sfizz_plan;
use nodaw_dsp::traits::EngineFactories;

const RATE: f32 = INTERNAL_SAMPLE_RATE as f32;
const PHRASE_REPEATS: u64 = 4;
const PHRASE_FRAMES: u64 = PHRASE_REPEATS * 150_000 + 48_000;
const MAX_LOUDNESS_DELTA_LU: f32 = 1.5;
const MACRO_LEVEL_LU: f32 = 0.4;
const MACRO_BAND_DB: f32 = 0.6;
const MACRO_CENTROID_REL: f32 = 0.02;
const MACRO_FRAME_DB: f32 = 1.0;
const MAX_PRESET_DELTA_LU: f32 = 1.5;
const MIN_LOW_CORRELATION: f64 = 0.98;

#[derive(serde::Deserialize)]
struct ChainFixture {
    chains: Vec<ChainEntry>,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct ChainEntry {
    id: String,
    makeup_db: f32,
    inserts: Vec<InsertPlan>,
    macros: Vec<MacroEntry>,
}

#[derive(serde::Deserialize)]
struct MacroEntry {
    name: String,
    min: Vec<InsertPlan>,
    max: Vec<InsertPlan>,
}

struct Metrics {
    lufs: f32,
    bands: [f32; 3],
    centroid: f32,
    spectrogram: spectrum::Spectrogram,
}

fn fixture() -> ChainFixture {
    serde_json::from_str(include_str!(
        "../../../tests/Application/Audio/Config/instrument-chains.fixture.json"
    ))
    .expect("chain fixture")
}

fn content_root() -> PathBuf {
    if let Ok(dir) = std::env::var("NODAW_CONTENT_DIR") {
        return PathBuf::from(dir);
    }

    let home = std::env::var("HOME").unwrap_or_else(|_| ".".into());

    PathBuf::from(home).join(".cache/nodaw/content")
}

fn manifest(root: &Path, pack: &str) -> Option<serde_json::Value> {
    let text = std::fs::read_to_string(root.join(pack).join("pack.json")).ok()?;

    serde_json::from_str(&text).ok()
}

fn source(root: &Path, chain: &str) -> (InstrumentPlan, u8, bool) {
    let synth = match chain {
        "pad-lush" | "lead-delay" => Some(60),
        "pluck-room" => Some(72),
        "synth-bass" => Some(36),
        _ => None,
    };
    let (pack, id, pitch) = match chain {
        "bass-di" | "bass-amp" => ("growly-bass", "growly-bass/clean", 36),
        "epiano" | "tape-keys" => ("salamander", "salamander/grand", 60),
        _ => ("emily-guitar", "emily-guitar/clean", 52),
    };
    let installed = manifest(root, pack).and_then(|value| {
        let entry = value["instruments"]
            .as_array()?
            .iter()
            .find(|entry| entry["id"] == id)?
            .clone();

        Some(sfizz_plan(
            format!("{pack}/{}", entry["path"].as_str()?),
            entry["gainDb"].as_f64()? as f32,
        ))
    });

    let fallback = || {
        test_instrument_plan(
            TEST_SINE,
            -6.0,
            EnvelopeParams {
                attack_s: 0.002,
                decay_s: 0.6,
                sustain: 0.3,
                release_s: 0.2,
            },
            FilterParams {
                kind: FilterKind::None,
                cutoff_hz: 10_000.0,
                resonance: 0.7,
            },
        )
    };

    if let Some(pitch) = synth {
        return (fallback(), pitch, true);
    }

    match installed {
        Some(instrument) => (instrument, pitch, true),
        None => (fallback(), pitch, false),
    }
}

fn phrase(root_pitch: u8) -> Vec<PlanEvent> {
    let mut events = Vec::new();

    let notes = [(0u8, 100u8), (7, 80), (12, 110), (7, 70), (0, 95)];

    for (index, (offset, velocity)) in notes
        .iter()
        .cycle()
        .take(notes.len() * PHRASE_REPEATS as usize)
        .enumerate()
    {
        let frame = index as u64 * 30_000;
        let id = index as u64 + 1;
        let pitch = root_pitch + offset;

        events.push(PlanEvent {
            frame,
            kind: PlanEventKind::NoteOn {
                track: "chain".into(),
                id,
                pitch,
                velocity: *velocity,
                articulation: None,
                glide: false,
            },
        });
        events.push(PlanEvent {
            frame: frame + 26_000,
            kind: PlanEventKind::NoteOff {
                track: "chain".into(),
                id,
                pitch,
            },
        });
    }

    events
}

fn plan(
    instrument: &InstrumentPlan,
    inserts: Vec<InsertPlan>,
    gain_db: f32,
    events: Vec<PlanEvent>,
    frames: u64,
) -> RenderPlan {
    RenderPlan {
        version: PLAN_VERSION,
        engine: "instrument-chains".into(),
        gen: 1,
        sample_rate: INTERNAL_SAMPLE_RATE,
        duration_frames: frames,
        tempo_map: TempoMap {
            bpm: 120.0,
            changes: Vec::new(),
            meters: None,
        },
        tracks: vec![TrackPlan {
            id: "chain".into(),
            instrument: instrument.clone(),
            gain_db,
            pan: 0.0,
            mute: false,
            solo: false,
            bus: "master".into(),
            sends: Vec::new(),
            inserts,
        }],
        buses: Vec::new(),
        master: MasterPlan {
            gain_db: 0.0,
            inserts: Vec::new(),
        },
        events,
        automation: Vec::new(),
        dependencies: Vec::new(),
        hash: "instrument-chains".into(),
    }
}

fn render(root: &Path, plan: &RenderPlan) -> Vec<f32> {
    let factories = EngineFactories {
        instruments: Arc::new(DefaultInstrumentFactory::exporting(Some(
            root.to_path_buf(),
        ))),
        effects: EngineFactories::default().effects,
    };
    let mut engine =
        Engine::with_factories(plan, OutputMode::Export, factories).expect("chain plan");
    let mut output = vec![0.0f32; plan.duration_frames as usize * 2];

    engine.process(&mut output);

    assert!(
        output.iter().all(|sample| sample.is_finite()),
        "non-finite chain output"
    );

    output
}

fn centroid(spectrogram: &spectrum::Spectrogram) -> f32 {
    let (mut weighted, mut total) = (0.0f64, 0.0f64);

    for frame in 0..spectrogram.frames {
        for band in 0..spectrogram.bands {
            let power =
                10f64.powf(spectrogram.data_db[frame * spectrogram.bands + band] as f64 / 10.0);

            weighted += power * band as f64;
            total += power;
        }
    }

    if total <= 0.0 {
        return 0.0;
    }

    (weighted / total) as f32
}

fn measure(output: &[f32]) -> Metrics {
    let analysis = spectrum::analyze(output, RATE);

    Metrics {
        lufs: loudness::measure(output, RATE)
            .integrated_lufs
            .unwrap_or(-120.0),
        bands: analysis.bands,
        centroid: centroid(&analysis.spectrogram),
        spectrogram: analysis.spectrogram,
    }
}

fn frame_distance(left: &spectrum::Spectrogram, right: &spectrum::Spectrogram) -> f32 {
    let (mut sum, mut count) = (0.0f64, 0usize);

    for (a, b) in left.data_db.iter().zip(right.data_db.iter()) {
        if a.max(*b) > -70.0 {
            sum += (a - b).abs() as f64;
            count += 1;
        }
    }

    if count == 0 {
        return 0.0;
    }

    (sum / count as f64) as f32
}

fn low_band_correlation(output: &[f32]) -> f64 {
    let coefficient = 1.0 - (-core::f64::consts::TAU * 150.0 / RATE as f64).exp();
    let (mut left, mut right) = ([0.0f64; 2], [0.0f64; 2]);
    let (mut product, mut left_power, mut right_power) = (0.0f64, 0.0f64, 0.0f64);

    for frame in output.chunks_exact(2) {
        left[0] += coefficient * (frame[0] as f64 - left[0]);
        left[1] += coefficient * (left[0] - left[1]);
        right[0] += coefficient * (frame[1] as f64 - right[0]);
        right[1] += coefficient * (right[0] - right[1]);
        product += left[1] * right[1];
        left_power += left[1] * left[1];
        right_power += right[1] * right[1];
    }

    if left_power <= 1.0e-12 || right_power <= 1.0e-12 {
        return 1.0;
    }

    product / (left_power * right_power).sqrt()
}

#[test]
fn chains_are_loudness_neutral_and_their_macros_are_audible() {
    let root = content_root();
    let chains = fixture().chains;
    let failures: Vec<String> =
        nodaw_dsp::testing::parallel_map(&chains, |chain| check_chain(&root, chain))
            .into_iter()
            .flatten()
            .collect();

    assert!(failures.is_empty(), "{}", failures.join("\n"));
}

fn check_chain(root: &Path, chain: &ChainEntry) -> Vec<String> {
    let mut failures = Vec::new();
    let (instrument, pitch, measured_on) = source(root, &chain.id);
    let events = phrase(pitch);
    let dry = measure(&render(
        root,
        &plan(&instrument, Vec::new(), -8.0, events.clone(), PHRASE_FRAMES),
    ));
    let wet_output = render(
        root,
        &plan(
            &instrument,
            chain.inserts.clone(),
            -8.0 + chain.makeup_db,
            events.clone(),
            PHRASE_FRAMES,
        ),
    );
    let wet = measure(&wet_output);
    let delta = wet.lufs - dry.lufs;

    eprintln!(
        "[instrument-chains] {}: dry {:.1} LUFS, chain {:.1} LUFS with makeup {:+.1} dB (raw {:+.1} LU)",
        chain.id,
        dry.lufs,
        wet.lufs,
        chain.makeup_db,
        delta - chain.makeup_db
    );

    if !measured_on {
        eprintln!(
            "[instrument-chains] {}: its recording is not installed; makeup and macros not checked",
            chain.id
        );
    } else if delta.abs() > MAX_LOUDNESS_DELTA_LU {
        failures.push(format!(
            "{}: {delta:+.1} LU against the dry instrument (set makeupDb to {:+.1})",
            chain.id,
            chain.makeup_db - delta
        ));
    }

    if chain.id.starts_with("bass-") {
        let dry_correlation = low_band_correlation(&render(
            root,
            &plan(&instrument, Vec::new(), -8.0, events.clone(), PHRASE_FRAMES),
        ));
        let correlation = low_band_correlation(&wet_output);

        if correlation < MIN_LOW_CORRELATION.min(dry_correlation - 0.01) {
            failures.push(format!(
                "{}: low band correlation {correlation:.3} (dry {dry_correlation:.3})",
                chain.id
            ));
        }
    }

    for entry in chain.macros.iter().filter(|_| measured_on) {
        let low = measure(&render(
            root,
            &plan(
                &instrument,
                entry.min.clone(),
                -8.0,
                events.clone(),
                PHRASE_FRAMES,
            ),
        ));
        let high = measure(&render(
            root,
            &plan(
                &instrument,
                entry.max.clone(),
                -8.0,
                events.clone(),
                PHRASE_FRAMES,
            ),
        ));
        let level = (high.lufs - low.lufs).abs();
        let band = low
            .bands
            .iter()
            .zip(high.bands.iter())
            .map(|(a, b)| (a - b).abs())
            .fold(0.0f32, f32::max);
        let centroid = (high.centroid - low.centroid).abs() / low.centroid.max(1.0e-3);
        let frames = frame_distance(&low.spectrogram, &high.spectrogram);

        eprintln!(
            "[instrument-chains] {}.{}: level {level:.2} LU, band {band:.2} dB, centroid {:.1} %, frames {frames:.2} dB",
            chain.id,
            entry.name,
            centroid * 100.0
        );

        if level < MACRO_LEVEL_LU
            && band < MACRO_BAND_DB
            && centroid < MACRO_CENTROID_REL
            && frames < MACRO_FRAME_DB
        {
            failures.push(format!("{}.{}: inaudible", chain.id, entry.name));
        }
    }

    failures
}

fn peak_db(output: &[f32]) -> f32 {
    20.0 * output
        .iter()
        .fold(0.0f32, |peak, sample| peak.max(sample.abs()))
        .max(1.0e-9)
        .log10()
}

#[test]
fn chained_pack_instruments_keep_their_calibrated_level() {
    let root = content_root();
    let chains = fixture().chains;
    let Ok(packs) = std::fs::read_dir(&root) else {
        return;
    };
    let mut chained = Vec::new();

    for pack in packs.flatten() {
        let name = pack.file_name().to_string_lossy().into_owned();
        let Some(value) = manifest(&root, &name) else {
            continue;
        };

        for entry in value["instruments"].as_array().into_iter().flatten() {
            if entry["defaultChain"].is_string() {
                chained.push((name.clone(), entry.clone()));
            }
        }
    }

    if chained.is_empty() {
        eprintln!("instrument_chains: no chained pack instruments installed, skipped");
    }

    let failures: Vec<String> = nodaw_dsp::testing::parallel_map(&chained, |(pack, entry)| {
        check_pack_instrument(&root, &chains, pack, entry)
    })
    .into_iter()
    .flatten()
    .collect();

    assert!(failures.is_empty(), "{}", failures.join("\n"));
}

fn check_pack_instrument(
    root: &Path,
    chains: &[ChainEntry],
    pack: &str,
    entry: &serde_json::Value,
) -> Vec<String> {
    let mut failures = Vec::new();
    let chain_id = entry["defaultChain"].as_str().expect("default chain");
    let chain = chains
        .iter()
        .find(|chain| chain.id == chain_id)
        .expect("known chain");
    let id = entry["id"].as_str().unwrap_or_default();
    let pitch = entry["playableRange"][0]
        .as_u64()
        .map_or(48, |low| low as u8 + 12);
    let instrument = sfizz_plan(
        format!("{pack}/{}", entry["path"].as_str().expect("path")),
        entry["gainDb"].as_f64().unwrap_or(0.0) as f32,
    );
    let dry = measure(&render(
        root,
        &plan(&instrument, Vec::new(), -8.0, phrase(pitch), PHRASE_FRAMES),
    ));
    let correction = entry["chainGainDb"]
        .as_f64()
        .map_or(chain.makeup_db, |gain| gain as f32);
    let wet_output = render(
        root,
        &plan(
            &instrument,
            chain.inserts.clone(),
            -8.0 + correction,
            phrase(pitch),
            PHRASE_FRAMES,
        ),
    );
    let wet = measure(&wet_output);
    let delta = wet.lufs - dry.lufs;
    let wet_peak = peak_db(&wet_output);

    eprintln!("[instrument-chains] {id} ({chain_id}): chain {delta:+.1} LU at {correction:+.1} dB, peak {wet_peak:.1} dBFS -> chainGainDb {:.1}", correction - delta);

    if delta.abs() > MAX_PRESET_DELTA_LU {
        failures.push(format!("{id} with {chain_id}: {delta:+.1} LU against the dry recording (set chainGainDb to {:.1})", correction - delta));
    }

    if wet_peak > -1.0 {
        failures.push(format!("{id} with {chain_id}: peaks at {wet_peak:.1} dBFS"));
    }

    failures
}

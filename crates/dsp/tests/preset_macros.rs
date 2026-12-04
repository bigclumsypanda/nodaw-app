use nodaw_dsp::analysis::{loudness, spectrum};
use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::plan::{InstrumentPlan, PlanEvent, PlanEventKind, RenderPlan};

#[derive(serde::Deserialize)]
struct MacroFixture {
    presets: Vec<MacroEntry>,
}

#[derive(serde::Deserialize)]
struct MacroEntry {
    id: String,
    macros: Vec<MacroVariant>,
}

#[derive(serde::Deserialize)]
struct MacroVariant {
    name: String,
    target: String,
    min: InstrumentPlan,
    max: InstrumentPlan,
}

#[derive(serde::Deserialize)]
struct PlanFixture {
    presets: Vec<PlanEntry>,
}

#[derive(serde::Deserialize)]
struct PlanEntry {
    id: String,
    role: String,
    plan: RenderPlan,
}

const BAND_DELTA_DB: f32 = 0.6;
const LEVEL_DELTA_LU: f32 = 0.4;
const CENTROID_DELTA_REL: f32 = 0.02;
const ENVELOPE_DELTA_REL: f32 = 0.15;
const MELODY_FRAMES: u64 = 168_000;
const DRUM_FRAMES: u64 = 96_000;
const TRIAD_ON_FRAME: u64 = 72_000;
const TRIAD_OFF_FRAME: u64 = 108_000;
const PAD_TRIAD_OFF_FRAME: u64 = TRIAD_ON_FRAME + 192_000;
const PAD_FRAMES: u64 = PAD_TRIAD_OFF_FRAME + 60_000;

#[derive(Clone, Copy)]
enum Phrase {
    Drums,
    Melody,
    Pad,
}

impl Phrase {
    fn for_preset(id: &str, role: &str) -> Self {
        if id.starts_with("drum/") {
            return Self::Drums;
        }

        if role == "pad" {
            return Self::Pad;
        }

        Self::Melody
    }

    fn frames(self) -> u64 {
        match self {
            Self::Drums => DRUM_FRAMES,
            Self::Melody => MELODY_FRAMES,
            Self::Pad => PAD_FRAMES,
        }
    }

    fn events(self, track: &str) -> Vec<PlanEvent> {
        match self {
            Self::Drums => drum_events(track),
            Self::Melody => melody_events(track, TRIAD_OFF_FRAME),
            Self::Pad => melody_events(track, PAD_TRIAD_OFF_FRAME),
        }
    }
}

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

fn melody_events(track: &str, triad_off: u64) -> Vec<PlanEvent> {
    let mut events = Vec::new();

    for (index, pitch) in [60u8, 64, 67].iter().enumerate() {
        let frame = index as u64 * 24_000;
        let id = index as u64 + 1;

        events.push(note(track, frame, id, *pitch, true));
        events.push(note(track, frame + 22_000, id, *pitch, false));
    }

    for (index, pitch) in [60u8, 64, 67].iter().enumerate() {
        events.push(note(track, TRIAD_ON_FRAME, index as u64 + 10, *pitch, true));
    }

    for (index, pitch) in [60u8, 64, 67].iter().enumerate() {
        events.push(note(track, triad_off, index as u64 + 10, *pitch, false));
    }

    events.sort_by_key(|event| event.frame);

    events
}

fn drum_events(track: &str) -> Vec<PlanEvent> {
    let mut events = Vec::new();
    let mut id = 0u64;
    let mut hit = |frame: u64, pitch: u8| {
        id += 1;
        events.push(note(track, frame, id, pitch, true));
        events.push(note(track, frame + 4_000, id, pitch, false));
    };

    for step in 0..8u64 {
        hit(step * 12_000, 42);
    }

    hit(0, 36);
    hit(24_000, 38);
    hit(48_000, 36);
    hit(72_000, 38);
    hit(60_000, 46);
    hit(72_000, 39);
    hit(84_000, 41);

    events.sort_by_key(|event| event.frame);

    events
}

fn variant_plan(base: &RenderPlan, instrument: InstrumentPlan, phrase: Phrase) -> RenderPlan {
    let mut plan = base.clone();
    let track = plan
        .tracks
        .first()
        .map(|track| track.id.clone())
        .unwrap_or_else(|| "t".into());

    if let Some(first) = plan.tracks.first_mut() {
        first.instrument = instrument;
    }

    plan.duration_frames = phrase.frames();
    plan.events = phrase.events(&track);

    for track in &mut plan.tracks {
        track.inserts.clear();
    }

    for bus in &mut plan.buses {
        bus.inserts.clear();
    }

    plan.master.inserts.clear();

    plan
}

struct Metrics {
    lufs: f32,
    bands: [f32; 3],
    centroid: f32,
    transients: usize,
    attack_ms: f32,
    decay_ms: f32,
}

fn centroid(spectrogram: &nodaw_dsp::analysis::spectrum::Spectrogram) -> f32 {
    let mut weighted = 0.0f64;
    let mut total = 0.0f64;

    for frame in 0..spectrogram.frames {
        for band in 0..spectrogram.bands {
            let db = spectrogram.data_db[frame * spectrogram.bands + band] as f64;
            let power = 10f64.powf(db / 10.0);

            weighted += power * band as f64;
            total += power;
        }
    }

    if total <= 0.0 {
        return 0.0;
    }

    (weighted / total) as f32
}

fn measure(plan: &RenderPlan, frames: u64) -> Metrics {
    let mut engine = Engine::new(plan, OutputMode::Export).expect("macro plan");
    let mut output = vec![0.0f32; frames as usize * 2];

    engine.process(&mut output);

    let loudness = loudness::measure(&output, 48_000.0);
    let analysis = spectrum::analyze(&output, 48_000.0);
    let mono: Vec<f32> = output
        .chunks(2)
        .map(|frame| 0.5 * (frame[0] + frame[1]))
        .collect();
    let peak = mono
        .iter()
        .fold(0.0f32, |peak, sample| peak.max(sample.abs()));
    let peak_index = mono
        .iter()
        .position(|sample| sample.abs() >= peak * 0.999)
        .unwrap_or(0);
    let attack_ms = peak_index as f32 / 48.0;
    let threshold = peak * 0.1;
    let decay_index = mono
        .iter()
        .skip(peak_index)
        .position(|sample| sample.abs() <= threshold)
        .map(|offset| peak_index + offset)
        .unwrap_or(mono.len());
    let decay_ms = (decay_index - peak_index) as f32 / 48.0;

    Metrics {
        lufs: loudness.integrated_lufs.unwrap_or_else(|| {
            let rms = (mono.iter().map(|sample| sample * sample).sum::<f32>()
                / mono.len().max(1) as f32)
                .sqrt();

            if rms <= 1.0e-9 {
                -120.0
            } else {
                20.0 * libm::log10f(rms)
            }
        }),
        bands: analysis.bands,
        centroid: centroid(&analysis.spectrogram),
        transients: analysis.transients.len(),
        attack_ms,
        decay_ms,
    }
}

#[test]
fn every_preset_macro_is_audible() {
    let macros: MacroFixture = serde_json::from_str(include_str!(
        "../../../tests/Application/Audio/Config/preset-macros.fixture.json"
    ))
    .expect("macro fixture parses");
    let plans: PlanFixture = serde_json::from_str(include_str!(
        "../../../tests/Application/Audio/Config/preset-plans.fixture.json"
    ))
    .expect("preset fixture parses");

    let mut failures = Vec::new();
    let mut jobs = Vec::new();

    for entry in &macros.presets {
        let Some(base) = plans.presets.iter().find(|plan| plan.id == entry.id) else {
            failures.push(format!("{}: no base plan in the preset fixture", entry.id));

            continue;
        };

        jobs.extend(entry.macros.iter().map(|variant| (entry, base, variant)));
    }

    let checked = jobs.len();

    failures.extend(
        nodaw_dsp::testing::parallel_map(&jobs, |(entry, base, variant)| {
            let mut failures = Vec::new();
            let phrase = Phrase::for_preset(&entry.id, &base.role);
            let frames = phrase.frames();

        let min = measure(
                &variant_plan(&base.plan, variant.min.clone(), phrase),
                frames,
            );
            let max = measure(
                &variant_plan(&base.plan, variant.max.clone(), phrase),
                frames,
            );
            let band_delta = (0..3)
                .map(|index| (min.bands[index] - max.bands[index]).abs())
                .fold(0.0f32, f32::max);
            let level_delta = (min.lufs - max.lufs).abs();
            let centroid_rel = if min.centroid.max(max.centroid) > 0.5 {
                (min.centroid - max.centroid).abs() / min.centroid.max(max.centroid)
            } else {
                0.0
            };
            let transient_delta = min.transients != max.transients;
            let attack_rel = if min.attack_ms.max(max.attack_ms) > 1.0 {
                (min.attack_ms - max.attack_ms).abs() / min.attack_ms.max(max.attack_ms)
            } else {
                0.0
            };
            let decay_rel = if min.decay_ms.max(max.decay_ms) > 1.0 {
                (min.decay_ms - max.decay_ms).abs() / min.decay_ms.max(max.decay_ms)
            } else {
                0.0
            };
            let audible = band_delta >= BAND_DELTA_DB
                || level_delta >= LEVEL_DELTA_LU
                || centroid_rel >= CENTROID_DELTA_REL
                || transient_delta
                || attack_rel >= ENVELOPE_DELTA_REL
                || decay_rel >= ENVELOPE_DELTA_REL;

            println!(
                "[nodaw] macro {:<28} {:<14} bands {:>5.2} dB level {:>5.2} LU centroid {:>5.3} attack {:>5.2} decay {:>5.2} transients {}",
                entry.id,
                variant.name,
                band_delta,
                level_delta,
                centroid_rel,
                attack_rel,
                decay_rel,
                if transient_delta { "differ" } else { "same" },
            );

            if !audible {
                failures.push(format!(
                    "{}: macro `{}` ({}) is inaudible (bands {band_delta:.2} dB, level {level_delta:.2} LU, centroid {centroid_rel:.3}, attack {attack_rel:.2}, decay {decay_rel:.2})",
                    entry.id, variant.name, variant.target
                ));
            }

            if min.lufs < -60.0 || max.lufs < -60.0 {
                failures.push(format!(
                    "{}: macro `{}` ({}) is silent at an extreme ({:.1} / {:.1} LUFS)",
                    entry.id, variant.name, variant.target, min.lufs, max.lufs
                ));
            }

            failures
        })
        .into_iter()
        .flatten(),
    );

    println!("[nodaw] macro audibility checked {checked} macros");

    assert!(
        failures.is_empty(),
        "inaudible macros:\n{}",
        failures.join("\n")
    );
}

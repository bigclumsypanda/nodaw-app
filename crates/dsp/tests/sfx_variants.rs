use nodaw_dsp::analysis::spectrum;
use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::patch::parse_patch_text;
use nodaw_dsp::plan::{PlanEventKind, RenderPlan};
use nodaw_dsp::safety::SAFETY_CEILING;

const SAMPLE_RATE: f32 = 48_000.0;
const EVENT_WINDOW_FRAMES: usize = 24_000;
const OCTAVES: [u8; 3] = [36, 60, 84];
const RMS_TARGET_DB: f32 = -18.0;
const RMS_TOLERANCE_DB: f32 = 3.0;
const PEAK_LIMIT_DB: f32 = -2.5;
const SET_SPREAD_DB: f32 = 6.0;
const VARIANT_SPREAD_DB: f32 = 2.0;
const EARLY_WINDOW: (usize, usize) = (0, 3_840);
const LATE_WINDOW: (usize, usize) = (5_760, 12_000);
const PARTIAL_LOW_HZ: f32 = 100.0;
const PARTIAL_HIGH_HZ: f32 = 4_000.0;
const PARTIAL_STEPS: usize = 240;
const RISE_RATIO: f32 = 1.15;
const PARTIAL_TOLERANCE: f32 = 1.05;

#[derive(serde::Deserialize)]
struct Fixture {
    recipes: Vec<Entry>,
}

#[derive(serde::Deserialize)]
struct Entry {
    recipe: Recipe,
    variants: Vec<RenderPlan>,
}

#[derive(serde::Deserialize)]
struct Recipe {
    id: String,
    #[allow(dead_code)]
    name: String,
    #[allow(dead_code)]
    tags: Vec<String>,
    #[allow(dead_code)]
    description: String,
    text: String,
}

#[derive(Clone, Copy)]
struct Metrics {
    peak_db: f32,
    rms_db: f32,
    bands: [f32; 3],
    centroid_hz: f32,
}

fn db(value: f32) -> f32 {
    20.0 * value.max(1.0e-9).log10()
}

fn render_at(plan: &RenderPlan, note: u8) -> Vec<f32> {
    let mut plan = plan.clone();

    for track in &mut plan.tracks {
        track.inserts.clear();
    }

    for bus in &mut plan.buses {
        bus.inserts.clear();
    }

    plan.master.inserts.clear();

    for event in &mut plan.events {
        match &mut event.kind {
            PlanEventKind::NoteOn { pitch, .. } | PlanEventKind::NoteOff { pitch, .. } => {
                *pitch = note;
            }
            PlanEventKind::Control { .. }
            | PlanEventKind::PitchBend { .. }
            | PlanEventKind::Midi { .. } => {}
        }
    }

    let frames = plan.duration_frames as usize;
    let mut engine = Engine::new(&plan, OutputMode::Export).expect("sfx plan");
    let mut output = vec![0.0f32; frames * 2];

    engine.process(&mut output);

    output
}

fn metrics(output: &[f32]) -> Metrics {
    let window = &output[..(EVENT_WINDOW_FRAMES * 2).min(output.len())];
    let mut peak = 0.0f32;
    let mut sum_sq = 0.0f64;
    let mut count = 0usize;

    for sample in window {
        if sample.is_finite() {
            peak = peak.max(sample.abs());
            sum_sq += (*sample as f64) * (*sample as f64);
            count += 1;
        }
    }

    let rms = if count == 0 {
        0.0
    } else {
        (sum_sq / count as f64).sqrt() as f32
    };
    let analysis = spectrum::analyze(window, SAMPLE_RATE);

    Metrics {
        peak_db: db(peak),
        rms_db: db(rms),
        bands: analysis.bands,
        centroid_hz: centroid_hz(&analysis.spectrogram),
    }
}

fn centroid_hz(spectrogram: &spectrum::Spectrogram) -> f32 {
    let mut weighted = 0.0f64;
    let mut total = 0.0f64;

    for frame in 0..spectrogram.frames {
        for band in 0..spectrogram.bands {
            let db = spectrogram.data_db[frame * spectrogram.bands + band] as f64;
            let power = 10f64.powf(db / 10.0);
            let center = band_center_hz(band, spectrogram.bands);

            weighted += power * center;
            total += power;
        }
    }

    if total <= 0.0 {
        return 0.0;
    }

    (weighted / total) as f32
}

fn band_center_hz(band: usize, bands: usize) -> f64 {
    let hz_to_mel = |hz: f64| 2_595.0 * (1.0 + hz / 700.0).log10();
    let mel_to_hz = |mel: f64| 700.0 * (10f64.powf(mel / 2_595.0) - 1.0);
    let low = hz_to_mel(20.0);
    let high = hz_to_mel(SAMPLE_RATE as f64 * 0.5);

    mel_to_hz(low + (high - low) * (band as f64 + 0.5) / bands as f64)
}

fn dominant_partial(output: &[f32], window: (usize, usize)) -> f32 {
    let (start, end) = window;
    let frames = end.min(output.len() / 2);
    let mut best_power = 0.0f64;
    let mut best_hz = PARTIAL_LOW_HZ as f64;
    let ratio = (PARTIAL_HIGH_HZ / PARTIAL_LOW_HZ) as f64;

    for step in 0..=PARTIAL_STEPS {
        let hz = PARTIAL_LOW_HZ as f64 * ratio.powf(step as f64 / PARTIAL_STEPS as f64);
        let omega = core::f64::consts::TAU * hz / SAMPLE_RATE as f64;
        let coeff = 2.0 * omega.cos();
        let (mut s1, mut s2) = (0.0f64, 0.0f64);

        for frame in start..frames {
            let sample = (output[frame * 2] as f64 + output[frame * 2 + 1] as f64) * 0.5;
            let s0 = sample + coeff * s1 - s2;

            s2 = s1;
            s1 = s0;
        }

        let power = s1 * s1 + s2 * s2 - coeff * s1 * s2;

        if power > best_power {
            best_power = power;
            best_hz = hz;
        }
    }

    best_hz as f32
}

fn distinctness(left: &Metrics, right: &Metrics) -> (f32, f32, f32) {
    let level = (left.rms_db - right.rms_db).abs();
    let band = (0..3)
        .map(|index| (left.bands[index] - right.bands[index]).abs())
        .fold(0.0f32, f32::max);
    let centroid = (left.centroid_hz - right.centroid_hz).abs()
        / left.centroid_hz.max(right.centroid_hz).max(1.0)
        * 100.0;

    (level, band, centroid)
}

fn mean(rows: &[Metrics]) -> Metrics {
    let count = rows.len().max(1) as f32;
    let mut bands = [0.0f32; 3];

    for row in rows {
        for (index, value) in row.bands.iter().enumerate() {
            bands[index] += *value;
        }
    }

    for value in &mut bands {
        *value /= count;
    }

    Metrics {
        peak_db: rows.iter().map(|row| row.peak_db).sum::<f32>() / count,
        rms_db: rows.iter().map(|row| row.rms_db).sum::<f32>() / count,
        bands,
        centroid_hz: rows.iter().map(|row| row.centroid_hz).sum::<f32>() / count,
    }
}

fn min_max(values: impl Iterator<Item = f32>) -> (f32, f32) {
    values.fold((f32::INFINITY, f32::NEG_INFINITY), |(min, max), value| {
        (min.min(value), max.max(value))
    })
}

fn fixture() -> Fixture {
    serde_json::from_str(include_str!(
        "../../../tests/Application/Audio/Config/sfx-variants.fixture.json"
    ))
    .expect("sfx fixture parses")
}

#[test]
fn sfx_variants_are_level_matched_and_distinct() {
    let fixture = fixture();
    let mut failures: Vec<String> = Vec::new();

    assert_eq!(
        fixture.recipes.len(),
        2,
        "two curated SFX recipes: coin and laser"
    );

    for entry in &fixture.recipes {
        parse_patch_text(&entry.recipe.text.replace(" | ", "\n"))
            .unwrap_or_else(|error| panic!("{}: {error}", entry.recipe.id));

        for &octave in &OCTAVES {
            let mut rows = Vec::new();

            for (index, plan) in entry.variants.iter().enumerate() {
                let output = render_at(plan, octave);

                assert!(
                    output.iter().all(|sample| sample.is_finite()),
                    "{}[{index}]@C{octave} produced non-finite samples",
                    entry.recipe.id
                );

                let metrics = metrics(&output);
                let peak = 10.0f32.powf(metrics.peak_db / 20.0);

                assert!(
                    metrics.peak_db > -60.0,
                    "{}[{index}]@C{octave} rendered silence",
                    entry.recipe.id
                );
                assert!(
                    peak <= SAFETY_CEILING + 1.0e-4,
                    "{}[{index}]@C{octave} peak {peak:.4} breached the safety ceiling {SAFETY_CEILING:.4}",
                    entry.recipe.id
                );

                if (metrics.rms_db - RMS_TARGET_DB).abs() > RMS_TOLERANCE_DB {
                    failures.push(format!(
                        "{}[{index}]@C{octave}: RMS {:.1} dB outside {:.0} +/- {:.0} dB",
                        entry.recipe.id, metrics.rms_db, RMS_TARGET_DB, RMS_TOLERANCE_DB
                    ));
                }

                if metrics.peak_db > PEAK_LIMIT_DB {
                    failures.push(format!(
                        "{}[{index}]@C{octave}: peak {:.1} dB above {PEAK_LIMIT_DB} dB",
                        entry.recipe.id, metrics.peak_db
                    ));
                }

                rows.push(metrics);
            }

            let (rms_min, rms_max) = min_max(rows.iter().map(|row| row.rms_db));
            let (peak_min, peak_max) = min_max(rows.iter().map(|row| row.peak_db));
            let partial = if entry.recipe.id == "coin" {
                let mut early = 0.0f32;
                let mut late = 0.0f32;

                for plan in &entry.variants {
                    let output = render_at(plan, octave);

                    early += dominant_partial(&output, EARLY_WINDOW);
                    late += dominant_partial(&output, LATE_WINDOW);
                }

                let count = entry.variants.len().max(1) as f32;

                format!(
                    "  partial {:>5.0} -> {:>5.0} Hz",
                    early / count,
                    late / count
                )
            } else {
                String::new()
            };

            println!(
                "[sfx] {:<10} C{octave:<2} rms {rms_min:>6.1}..{rms_max:>6.1} dB  peak {peak_min:>6.1}..{peak_max:>6.1} dB{partial}",
                entry.recipe.id
            );

            if rms_max - rms_min > VARIANT_SPREAD_DB {
                failures.push(format!(
                    "{}@C{octave}: variant RMS spread {:.2} dB exceeds {VARIANT_SPREAD_DB}",
                    entry.recipe.id,
                    rms_max - rms_min
                ));
            }

            if peak_max - peak_min > VARIANT_SPREAD_DB {
                failures.push(format!(
                    "{}@C{octave}: variant peak spread {:.2} dB exceeds {VARIANT_SPREAD_DB}",
                    entry.recipe.id,
                    peak_max - peak_min
                ));
            }

            for left in 0..rows.len() {
                for right in (left + 1)..rows.len() {
                    let (level, band, centroid) = distinctness(&rows[left], &rows[right]);

                    if level < 0.15 && band < 0.3 && centroid < 1.5 {
                        failures.push(format!(
                            "{}@C{octave}: variants {left}/{right} are not distinct (level {level:.2} dB, band {band:.2} dB, centroid {centroid:.2}%)",
                            entry.recipe.id
                        ));
                    }
                }
            }
        }
    }

    assert!(
        failures.is_empty(),
        "SFX variants out of window:\n{}",
        failures.join("\n")
    );
}

#[test]
fn seven_recipes_are_level_matched_and_distinct() {
    let fixture = fixture();
    let mut means = Vec::new();

    for entry in &fixture.recipes {
        let mut rows = Vec::new();

        for &octave in &OCTAVES {
            for plan in &entry.variants {
                rows.push(metrics(&render_at(plan, octave)));
            }
        }

        let mean = mean(&rows);

        println!(
            "[sfx] {:<10} mean peak {:>6.1} dB  rms {:>6.1} dB  bands [{:>5.1} {:>5.1} {:>5.1}]  centroid {:>6.0} Hz",
            entry.recipe.id,
            mean.peak_db,
            mean.rms_db,
            mean.bands[0],
            mean.bands[1],
            mean.bands[2],
            mean.centroid_hz
        );

        means.push((entry.recipe.id.clone(), mean));
    }

    let (rms_min, rms_max) = min_max(means.iter().map(|(_, mean)| mean.rms_db));
    let mut failures = Vec::new();

    if rms_max - rms_min > SET_SPREAD_DB {
        failures.push(format!(
            "recipe RMS means spread {:.2} dB exceeds {SET_SPREAD_DB} dB ({rms_min:.1}..{rms_max:.1} dB)",
            rms_max - rms_min
        ));
    }

    for (id, mean) in &means {
        if (mean.rms_db - RMS_TARGET_DB).abs() > RMS_TOLERANCE_DB {
            failures.push(format!(
                "{id}: mean RMS {:.1} dB outside {RMS_TARGET_DB:.0} +/- {RMS_TOLERANCE_DB:.0} dB",
                mean.rms_db
            ));
        }
    }

    for left in 0..means.len() {
        for right in (left + 1)..means.len() {
            let (level, band, centroid) = distinctness(&means[left].1, &means[right].1);

            if level < 0.5 && band < 1.0 && centroid < 5.0 {
                failures.push(format!(
                    "{} and {} are too similar (level {level:.2} dB, band {band:.2} dB, centroid {centroid:.2}%)",
                    means[left].0, means[right].0
                ));
            }
        }
    }

    assert!(
        failures.is_empty(),
        "SFX recipes are not level matched or distinct:\n{}",
        failures.join("\n")
    );
}

#[test]
fn coin_rises_and_is_note_independent() {
    let fixture = fixture();
    let mut failures = Vec::new();
    let mut checked = 0usize;

    for entry in &fixture.recipes {
        if entry.recipe.id != "coin" {
            continue;
        }

        checked += 1;

        for (index, plan) in entry.variants.iter().enumerate() {
            let mut early = Vec::new();
            let mut late = Vec::new();

            for &octave in &OCTAVES {
                let output = render_at(plan, octave);

                early.push(dominant_partial(&output, EARLY_WINDOW));
                late.push(dominant_partial(&output, LATE_WINDOW));
            }

            println!(
                "[sfx] {:<6} #{index} early [{}] Hz  late [{}] Hz",
                entry.recipe.id,
                early
                    .iter()
                    .map(|hz| format!("{hz:.0}"))
                    .collect::<Vec<_>>()
                    .join(" "),
                late.iter()
                    .map(|hz| format!("{hz:.0}"))
                    .collect::<Vec<_>>()
                    .join(" ")
            );

            for octave in 0..OCTAVES.len() {
                if late[octave] < early[octave] * RISE_RATIO {
                    failures.push(format!(
                        "{}[{index}]@C{}: late partial {:.0} Hz does not rise from early {:.0} Hz",
                        entry.recipe.id, OCTAVES[octave], late[octave], early[octave]
                    ));
                }
            }

            for (window, values) in [("early", &early), ("late", &late)] {
                let (min, max) = min_max(values.iter().copied());
                let ratio = max / min.max(1.0);

                if ratio > PARTIAL_TOLERANCE {
                    failures.push(format!(
                        "{}[{index}]: {window} partial varies {ratio:.3}x across octaves ({} Hz)",
                        entry.recipe.id,
                        values
                            .iter()
                            .map(|hz| format!("{hz:.0}"))
                            .collect::<Vec<_>>()
                            .join("..")
                    ));
                }
            }
        }
    }

    assert_eq!(checked, 1, "coin is in the fixture");
    assert!(
        failures.is_empty(),
        "coin/jump do not rise or track the note:\n{}",
        failures.join("\n")
    );
}

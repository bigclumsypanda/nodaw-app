use std::path::PathBuf;

use nodaw_dsp::analysis::spectrum;
use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::export::encode_wav_16;
use nodaw_dsp::plan::RenderPlan;

const SAMPLE_RATE: f32 = 48_000.0;
const EVENT_WINDOW_FRAMES: usize = 24_000;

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
}

fn db(value: f32) -> f32 {
    20.0 * value.max(1.0e-9).log10()
}

fn render(plan: &RenderPlan) -> Vec<f32> {
    let frames = plan.duration_frames as usize;
    let mut engine = Engine::new(plan, OutputMode::Export).expect("sfx plan");
    let mut output = vec![0.0f32; frames * 2];

    engine.process(&mut output);

    output
}

fn band_center_hz(band: usize, bands: usize) -> f64 {
    let hz_to_mel = |hz: f64| 2_595.0 * (1.0 + hz / 700.0).log10();
    let mel_to_hz = |mel: f64| 700.0 * (10f64.powf(mel / 2_595.0) - 1.0);
    let low = hz_to_mel(20.0);
    let high = hz_to_mel(SAMPLE_RATE as f64 * 0.5);

    mel_to_hz(low + (high - low) * (band as f64 + 0.5) / bands as f64)
}

fn main() {
    let mut out = PathBuf::from("target/sfx-previews");
    let mut args = std::env::args().skip(1);

    while let Some(argument) = args.next() {
        if argument == "--out" {
            if let Some(value) = args.next() {
                out = PathBuf::from(value);
            }
        }
    }

    let fixture: Fixture = serde_json::from_str(include_str!(
        "../../../tests/Application/Audio/Config/sfx-variants.fixture.json"
    ))
    .expect("sfx fixture parses");

    std::fs::create_dir_all(&out).expect("preview directory");

    for entry in &fixture.recipes {
        for (index, plan) in entry.variants.iter().enumerate() {
            let output = render(plan);
            let window = &output[..(EVENT_WINDOW_FRAMES * 2).min(output.len())];
            let peak = window
                .iter()
                .fold(0.0f32, |peak, sample| peak.max(sample.abs()));
            let rms = (window.iter().map(|sample| sample * sample).sum::<f32>()
                / window.len().max(1) as f32)
                .sqrt();
            let analysis = spectrum::analyze(window, SAMPLE_RATE);
            let mut weighted = 0.0f64;
            let mut total = 0.0f64;

            for frame in 0..analysis.spectrogram.frames {
                for band in 0..analysis.spectrogram.bands {
                    let db = analysis.spectrogram.data_db[frame * analysis.spectrogram.bands + band]
                        as f64;
                    let power = 10f64.powf(db / 10.0);

                    weighted += power * band_center_hz(band, analysis.spectrogram.bands);
                    total += power;
                }
            }

            let centroid = if total <= 0.0 {
                0.0
            } else {
                (weighted / total) as f32
            };
            let path = out.join(format!("{}_{}.wav", entry.recipe.id, index + 1));

            std::fs::write(&path, encode_wav_16(&output, 48_000, None)).expect("preview wav");

            println!(
                "[sfx] {:<10} #{} peak {:>6.1} dB  rms {:>6.1} dB  bands [{:>5.1} {:>5.1} {:>5.1}]  centroid {:>6.0} Hz  {}",
                entry.recipe.id,
                index + 1,
                db(peak),
                db(rms),
                analysis.bands[0],
                analysis.bands[1],
                analysis.bands[2],
                centroid,
                path.display()
            );
        }
    }
}

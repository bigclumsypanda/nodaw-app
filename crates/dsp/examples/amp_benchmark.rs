use std::time::Instant;

use nodaw_dsp::amp::{AmpLibrary, AmpParams, AMP};
use nodaw_dsp::fx::StarterEffectFactory;
use nodaw_dsp::plan::InsertPlan;
use nodaw_dsp::traits::EffectFactory;

const RATE: f32 = 48_000.0;
const BLOCK: usize = 128;
const SECONDS: usize = 10;

fn main() {
    let root = env!("CARGO_MANIFEST_DIR");
    let defaults = [
        format!("{root}/../../target/nam-reference/core/example_models/wavenet_a1_standard.nam"),
        format!("{root}/../../target/nam-reference/core/example_models/A2.nam"),
        format!("{root}/../../target/nam-reference/core/example_models/A2.nam@0.4"),
        format!("{root}/../../target/nam-reference/bench/a1-standard.nam"),
        format!("{root}/../../target/nam-reference/bench/a1-lite.nam"),
        format!("{root}/../../target/nam-reference/bench/a1-feather.nam"),
        format!("{root}/../../target/nam-reference/bench/a1-nano.nam"),
        format!("{root}/tests/fixtures/nam/gen-lstm.nam"),
        format!("{root}/tests/fixtures/nam/core-lstm.nam"),
    ];
    let arguments: Vec<String> = std::env::args().skip(1).collect();
    let captures = if arguments.is_empty() {
        defaults.to_vec()
    } else {
        arguments
    };
    let frames = SECONDS * RATE as usize;
    let input: Vec<f32> = (0..frames)
        .flat_map(|frame| {
            let t = frame as f32 / RATE;
            let value = 0.4
                * libm::sinf(2.0 * core::f32::consts::PI * 110.0 * t)
                * libm::expf(-(t % 1.0) * 3.0);
            [value, value]
        })
        .collect();
    let mut output = vec![0.0f32; BLOCK * 2];

    println!("{:<60} {:>12} {:>10}", "capture", "µs / block", "% core");

    for capture in captures {
        let (path, size) = capture
            .split_once('@')
            .map_or((capture.as_str(), 1.0), |(path, size)| {
                (path, size.parse().unwrap_or(1.0))
            });
        let Ok(bytes) = std::fs::read(path) else {
            println!("{capture:<60} missing (run `pnpm nam:reference`)");
            continue;
        };

        if let Err(error) = AmpLibrary::register(path, &bytes) {
            println!("{capture:<60} {error}");
            continue;
        }

        let params = AmpParams {
            path: path.into(),
            input_db: 0.0,
            output_db: 0.0,
            calibrate: true,
            size,
            mix: 1.0,
            normalise: false,
        };
        let plan = InsertPlan {
            kind: AMP.into(),
            params: serde_json::to_value(params).expect("params"),
        };
        let mut effect = StarterEffectFactory.create(&plan, RATE).expect("amp");
        let started = Instant::now();

        for block in input.chunks_exact(BLOCK * 2) {
            effect.render(block, &mut output, BLOCK, RATE);
        }

        let elapsed = started.elapsed().as_secs_f64();
        let blocks = (frames / BLOCK) as f64;
        let name = std::path::Path::new(path)
            .file_name()
            .map_or(capture.clone(), |name| {
                format!(
                    "{}{}",
                    name.to_string_lossy(),
                    if size < 1.0 {
                        format!(" @{size}")
                    } else {
                        String::new()
                    }
                )
            });
        println!(
            "{name:<60} {:>12.1} {:>9.2}%",
            elapsed / blocks * 1e6,
            elapsed / SECONDS as f64 * 100.0
        );
    }
}

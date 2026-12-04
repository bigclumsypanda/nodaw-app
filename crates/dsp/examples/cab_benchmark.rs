use std::time::Instant;

use nodaw_dsp::dsp::fft::Fft;
use nodaw_dsp::fx::{CabLibrary, CabParams, StarterEffectFactory, CAB};
use nodaw_dsp::plan::InsertPlan;
use nodaw_dsp::traits::EffectFactory;

const RATE: f32 = 48_000.0;
const BLOCK: usize = 128;
const SECONDS: usize = 10;

fn wav(samples: &[f32]) -> Vec<u8> {
    let spec = hound::WavSpec {
        channels: 1,
        sample_rate: 48_000,
        bits_per_sample: 32,
        sample_format: hound::SampleFormat::Float,
    };
    let mut cursor = std::io::Cursor::new(Vec::new());
    let mut writer = hound::WavWriter::new(&mut cursor, spec).expect("wav");
    samples
        .iter()
        .for_each(|&sample| writer.write_sample(sample).expect("sample"));
    writer.finalize().expect("wav");
    cursor.into_inner()
}

fn main() {
    let frames = SECONDS * RATE as usize;
    let input: Vec<f32> = (0..frames * 2)
        .map(|index| libm::sinf(index as f32 * 0.01) * 0.3)
        .collect();
    let mut output = vec![0.0f32; BLOCK * 2];

    println!("{:<24} {:>12} {:>10}", "cabinet", "µs / block", "% core");

    for taps in [1_024usize, 4_096, 8_192, 16_384] {
        let ir: Vec<f32> = (0..taps)
            .map(|index| {
                libm::sinf(index as f32 * 0.7) * libm::expf(-(index as f32) / (taps as f32 / 4.0))
            })
            .collect();
        let path = format!("@bench/cab-{taps}");
        CabLibrary::register(&path, &wav(&ir), true).expect("ir");

        for stereo in [false, true] {
            let params = CabParams {
                path: path.clone(),
                gain_db: 0.0,
                low_cut_hz: 80.0,
                high_cut_hz: 8_000.0,
                stereo,
                mix: 1.0,
            };
            let plan = InsertPlan {
                kind: CAB.into(),
                params: serde_json::to_value(params).expect("params"),
            };
            let mut effect = StarterEffectFactory.create(&plan, RATE).expect("cab");
            let started = Instant::now();

            for block in input.chunks_exact(BLOCK * 2) {
                effect.render(block, &mut output, BLOCK, RATE);
            }

            let elapsed = started.elapsed().as_secs_f64();
            let label = format!("{taps} taps {}", if stereo { "stereo" } else { "mono" });
            println!(
                "{label:<24} {:>12.2} {:>9.2}%",
                elapsed / (frames / BLOCK) as f64 * 1e6,
                elapsed / SECONDS as f64 * 100.0
            );
        }
    }

    let size = 256;
    let runs = 200_000;
    let ours = Fft::new(size);
    let mut re = vec![0.5f32; size];
    let mut im = vec![0.0f32; size];
    let started = Instant::now();

    for _ in 0..runs {
        ours.forward(&mut re, &mut im);
        ours.inverse(&mut re, &mut im);
        re.iter_mut().for_each(|value| *value *= 1.0 / size as f32);
    }

    let ours_ns = started.elapsed().as_secs_f64() / runs as f64 * 1e9;
    let mut planner = rustfft::FftPlanner::<f32>::new();
    let forward = planner.plan_fft_forward(size);
    let inverse = planner.plan_fft_inverse(size);
    let mut buffer = vec![rustfft::num_complex::Complex::new(0.5f32, 0.0); size];
    let started = Instant::now();

    for _ in 0..runs {
        forward.process(&mut buffer);
        inverse.process(&mut buffer);
        buffer
            .iter_mut()
            .for_each(|value| *value *= 1.0 / size as f32);
    }

    let theirs_ns = started.elapsed().as_secs_f64() / runs as f64 * 1e9;
    println!(
        "FFT {size} forward+inverse: NoDAW {ours_ns:.0} ns, rustfft {theirs_ns:.0} ns ({:.2}×)",
        ours_ns / theirs_ns
    );
}

use std::path::{Path, PathBuf};

use nodaw_models::pack::{find_model, KIND_PERCEPTION};
use nodaw_models::perception::{PerceptionModels, INPUT_SAMPLE_RATE};

const SECONDS: usize = 30;
const DISTORTION: &str = "distorted clipping audio";

struct Degradation {
    name: &'static str,
    apply: fn(&[f32]) -> Vec<f32>,
    expect_drop: bool,
}

const DEGRADATIONS: [Degradation; 4] = [
    Degradation {
        name: "clip",
        apply: clip,
        expect_drop: true,
    },
    Degradation {
        name: "lowpass",
        apply: lowpass,
        expect_drop: true,
    },
    Degradation {
        name: "offkey",
        apply: offkey,
        expect_drop: true,
    },
    Degradation {
        name: "mono",
        apply: mono,
        expect_drop: false,
    },
];

fn main() -> Result<(), String> {
    let mut arguments = std::env::args().skip(1);
    let pack = PathBuf::from(
        arguments
            .next()
            .ok_or("usage: perception_degradations <pack dir> <wav>…")?,
    );
    let files: Vec<PathBuf> = arguments.map(PathBuf::from).collect();
    let mut models =
        PerceptionModels::load(&find_model(&pack, KIND_PERCEPTION)?.perception_files(&pack)?)?;
    let describe = vec![DISTORTION.to_owned()];
    let mut drops = [[0usize; 2]; DEGRADATIONS.len()];
    let mut sums = [[0.0f32; 3]; DEGRADATIONS.len()];

    println!(
        "song\t{}",
        DEGRADATIONS
            .iter()
            .map(|degradation| format!("{0} ΔPQ\t{0} ΔCE\t{0} Δdist", degradation.name))
            .collect::<Vec<_>>()
            .join("\t")
    );

    for file in &files {
        let audio = read_stereo(file)?;
        let base = models.score(&audio, &describe)?;
        let mut cells = Vec::new();

        for (index, degradation) in DEGRADATIONS.iter().enumerate() {
            let scores = models.score(&(degradation.apply)(&audio), &describe)?;
            let quality = scores.aesthetics.quality - base.aesthetics.quality;
            let enjoyment = scores.aesthetics.enjoyment - base.aesthetics.enjoyment;
            let distortion = scores.similarity[0].score - base.similarity[0].score;

            drops[index][0] += usize::from(quality < 0.0);
            drops[index][1] += usize::from(enjoyment < 0.0);
            sums[index][0] += quality;
            sums[index][1] += enjoyment;
            sums[index][2] += distortion;
            cells.push(format!("{quality:+.2}\t{enjoyment:+.2}\t{distortion:+.3}"));
        }

        println!(
            "{}\t{}",
            file.file_stem().unwrap_or_default().to_string_lossy(),
            cells.join("\t")
        );
    }

    let count = files.len().max(1);
    let mut failed = false;

    for (index, degradation) in DEGRADATIONS.iter().enumerate() {
        let [quality, enjoyment] = drops[index];
        let mean = |column: usize| sums[index][column] / count as f32;

        println!(
            "{}: PQ fell on {quality}/{count} (mean {:+.2}), CE on {enjoyment}/{count} (mean {:+.2}), distortion mean {:+.3}",
            degradation.name,
            mean(0),
            mean(1),
            mean(2)
        );

        failed |= degradation.expect_drop && (quality * 4 < count * 3 || mean(0) >= 0.0);
    }

    if failed {
        return Err("a surfaced score did not fall on a degradation".into());
    }

    Ok(())
}

fn clip(audio: &[f32]) -> Vec<f32> {
    audio
        .iter()
        .map(|sample| (sample * 8.0).clamp(-1.0, 1.0) * 0.5)
        .collect()
}

fn mono(audio: &[f32]) -> Vec<f32> {
    audio
        .chunks_exact(2)
        .flat_map(|frame| {
            let middle = 0.5 * (frame[0] + frame[1]);

            [middle, middle]
        })
        .collect()
}

fn lowpass(audio: &[f32]) -> Vec<f32> {
    let omega = 2.0 * std::f32::consts::PI * 800.0 / INPUT_SAMPLE_RATE as f32;
    let alpha = omega.sin() / (2.0 * std::f32::consts::FRAC_1_SQRT_2);
    let a0 = 1.0 + alpha;
    let b = [
        (1.0 - omega.cos()) / 2.0 / a0,
        (1.0 - omega.cos()) / a0,
        (1.0 - omega.cos()) / 2.0 / a0,
    ];
    let a = [-2.0 * omega.cos() / a0, (1.0 - alpha) / a0];
    let mut output = audio.to_vec();

    for _ in 0..2 {
        for channel in 0..2 {
            let (mut x1, mut x2, mut y1, mut y2) = (0.0f32, 0.0f32, 0.0f32, 0.0f32);

            for frame in 0..output.len() / 2 {
                let x = output[frame * 2 + channel];
                let y = b[0] * x + b[1] * x1 + b[2] * x2 - a[0] * y1 - a[1] * y2;

                (x2, x1, y2, y1) = (x1, x, y1, y);
                output[frame * 2 + channel] = y;
            }
        }
    }

    output
}

fn offkey(audio: &[f32]) -> Vec<f32> {
    let ratio = 2.0f64.powf(1.0 / 12.0);
    let frames = audio.len() / 2;

    (0..frames)
        .flat_map(|frame| {
            let source = ((frame as f64 * ratio) as usize).min(frames - 1);

            [
                audio[frame * 2] + 0.5 * audio[source * 2],
                audio[frame * 2 + 1] + 0.5 * audio[source * 2 + 1],
            ]
        })
        .collect()
}

fn read_stereo(path: &Path) -> Result<Vec<f32>, String> {
    let mut reader = hound::WavReader::open(path)
        .map_err(|error| format!("cannot read {}: {error}", path.display()))?;
    let spec = reader.spec();
    let scale = 1.0 / (1u64 << (spec.bits_per_sample.saturating_sub(1))) as f32;
    let samples: Vec<f32> = match spec.sample_format {
        hound::SampleFormat::Float => reader.samples::<f32>().collect::<Result<_, _>>(),
        hound::SampleFormat::Int => reader
            .samples::<i32>()
            .map(|sample| sample.map(|value| value as f32 * scale))
            .collect::<Result<_, _>>(),
    }
    .map_err(|error| format!("cannot decode {}: {error}", path.display()))?;
    let stereo: Vec<f32> = match spec.channels {
        1 => samples
            .iter()
            .flat_map(|&sample| [sample, sample])
            .collect(),
        _ => samples
            .chunks_exact(spec.channels as usize)
            .flat_map(|frame| [frame[0], frame[1]])
            .collect(),
    };
    let resampled = if spec.sample_rate == INPUT_SAMPLE_RATE {
        stereo
    } else {
        nodaw_dsp::sampler::wav::resample(&stereo, 2, spec.sample_rate, INPUT_SAMPLE_RATE)?
    };

    Ok(resampled
        .into_iter()
        .take(SECONDS * INPUT_SAMPLE_RATE as usize * 2)
        .collect())
}

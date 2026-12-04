use std::path::{Path, PathBuf};
use std::time::Instant;

use nodaw_models::pack::{find_model, KIND_PERCEPTION};
use nodaw_models::perception::{PerceptionModels, INPUT_SAMPLE_RATE};

fn main() -> Result<(), String> {
    let mut arguments = std::env::args().skip(1);
    let pack = PathBuf::from(
        arguments
            .next()
            .ok_or("usage: perception_score <pack dir> <wav>… [--describe <text>]…")?,
    );
    let mut files = Vec::new();
    let mut describe = Vec::new();

    while let Some(argument) = arguments.next() {
        if argument == "--describe" {
            describe.push(arguments.next().ok_or("--describe needs a text")?);
            continue;
        }

        files.push(PathBuf::from(argument));
    }

    let entry = find_model(&pack, KIND_PERCEPTION)?;
    let started = Instant::now();
    let mut models = PerceptionModels::load(&entry.perception_files(&pack)?)?;

    eprintln!("loaded in {:.2} s", started.elapsed().as_secs_f64());

    for file in files {
        let audio = read_stereo(&file)?;
        let started = Instant::now();
        let scores = models.score(&audio, &describe)?;
        let line = serde_json::json!({
            "file": file.display().to_string(),
            "aesthetics": scores.aesthetics,
            "similarity": scores.similarity,
            "seconds": started.elapsed().as_secs_f64(),
        });

        println!("{line}");
    }

    Ok(())
}

fn read_stereo(path: &Path) -> Result<Vec<f32>, String> {
    let mut reader = hound::WavReader::open(path)
        .map_err(|error| format!("cannot read {}: {error}", path.display()))?;
    let spec = reader.spec();
    let samples: Vec<f32> = match spec.sample_format {
        hound::SampleFormat::Float => reader.samples::<f32>().collect::<Result<_, _>>(),
        hound::SampleFormat::Int => {
            let scale = 1.0 / (1u64 << (spec.bits_per_sample - 1)) as f32;

            reader
                .samples::<i32>()
                .map(|sample| sample.map(|value| value as f32 * scale))
                .collect::<Result<_, _>>()
        }
    }
    .map_err(|error| format!("cannot decode {}: {error}", path.display()))?;
    let stereo: Vec<f32> = match spec.channels {
        1 => samples
            .iter()
            .flat_map(|&sample| [sample, sample])
            .collect(),
        2 => samples,
        count => samples
            .chunks_exact(count as usize)
            .flat_map(|frame| [frame[0], frame[1]])
            .collect(),
    };

    if spec.sample_rate == INPUT_SAMPLE_RATE {
        return Ok(stereo);
    }

    nodaw_dsp::sampler::wav::resample(&stereo, 2, spec.sample_rate, INPUT_SAMPLE_RATE)
}

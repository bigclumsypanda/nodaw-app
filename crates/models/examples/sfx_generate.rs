use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::time::Instant;

use nodaw_models::pack::{find_model, KIND_SFX_GENERATOR};
use nodaw_models::sfx::{GeneratedClip, SfxGenerator};

fn main() -> Result<(), String> {
    let arguments: Vec<String> = std::env::args().skip(1).collect();
    let [pack, out, prompts, ..] = arguments.as_slice() else {
        return Err("usage: sfx_generate <pack dir> <out dir> <prompts.txt> [--seeds N]".into());
    };
    let seeds = option(&arguments, "--seeds").unwrap_or(1);
    let pack = PathBuf::from(pack);
    let out = PathBuf::from(out);
    let threads = std::thread::available_parallelism()
        .map(|count| count.get())
        .unwrap_or(4)
        .min(8);

    std::fs::create_dir_all(&out)
        .map_err(|error| format!("cannot create {}: {error}", out.display()))?;

    let entry = find_model(&pack, KIND_SFX_GENERATOR)?;
    let started = Instant::now();
    let mut generator = SfxGenerator::load(&entry.sfx_generator_files(&pack)?, threads)?;

    eprintln!(
        "libsa3 {} loaded in {:.2} s",
        generator.runtime_version(),
        started.elapsed().as_secs_f64()
    );

    let text = std::fs::read_to_string(prompts)
        .map_err(|error| format!("cannot read {prompts}: {error}"))?;
    let cancel = AtomicBool::new(false);

    for line in text
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty() && !line.starts_with('#'))
    {
        let mut fields = line.split('|');
        let (Some(name), Some(seconds), Some(prompt)) =
            (fields.next(), fields.next(), fields.next())
        else {
            return Err(format!("expected name|seconds|prompt: {line}"));
        };
        let seconds: f64 = seconds
            .trim()
            .parse()
            .map_err(|_| format!("bad seconds in: {line}"))?;

        for seed in 1..=seeds {
            let started = Instant::now();
            let clip = generator
                .generate(prompt.trim(), seconds, seed, &cancel, &mut |_| {})
                .map_err(|error| error.to_string())?;
            let path = out.join(format!("{}-{seed}.wav", name.trim()));

            write_wav(&path, &clip)?;
            println!(
                "{}\t{seconds}\t{:.2}\t{}",
                path.display(),
                started.elapsed().as_secs_f64(),
                prompt.trim()
            );
        }
    }

    Ok(())
}

fn option(arguments: &[String], name: &str) -> Option<u64> {
    let index = arguments.iter().position(|argument| argument == name)?;

    arguments.get(index + 1)?.parse().ok()
}

fn write_wav(path: &Path, clip: &GeneratedClip) -> Result<(), String> {
    let spec = hound::WavSpec {
        channels: clip.channels as u16,
        sample_rate: clip.sample_rate,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };
    let mut writer = hound::WavWriter::create(path, spec).map_err(|error| error.to_string())?;

    for sample in &clip.interleaved {
        writer
            .write_sample((sample.clamp(-1.0, 1.0) * 32767.0).round() as i16)
            .map_err(|error| error.to_string())?;
    }

    writer.finalize().map_err(|error| error.to_string())
}

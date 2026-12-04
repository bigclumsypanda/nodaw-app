use std::path::Path;
use std::sync::atomic::AtomicBool;
use std::time::Instant;

use nodaw_models::audio;
use nodaw_models::music::{default_threads, Control, VocalSeparator};
use nodaw_models::pack::{find_model, KIND_VOCAL_SEPARATION};

#[path = "support/memory/mod.rs"]
mod memory;

fn main() -> Result<(), String> {
    let arguments: Vec<String> = std::env::args().skip(1).collect();
    let [root, input, output, ..] = arguments.as_slice() else {
        return Err("usage: clean_vocals <content root> <audio> <out.wav> [--from <s>] [--to <s>] [--compare <vocals.wav>]".into());
    };
    let pack = Path::new(root).join("vocal-separation");
    let entry = find_model(&pack, KIND_VOCAL_SEPARATION)?;
    let mut separator =
        VocalSeparator::load(&entry.vocal_separation_files(&pack)?, default_threads())?;
    let rate = separator.sample_rate();
    let decoded = audio::decode(
        &std::fs::read(input).map_err(|error| error.to_string())?,
        20 * 60,
    )?;
    let stereo = audio::resample_stereo(&decoded, rate)?;
    let frames = stereo.len() / 2;
    let from = seconds(&arguments, "--from")
        .map_or(0, |value| (value * f64::from(rate)) as usize)
        .min(frames);
    let to = seconds(&arguments, "--to")
        .map_or(frames, |value| (value * f64::from(rate)) as usize)
        .clamp(from, frames);
    let span = &stereo[2 * from..2 * to];
    let cancel = AtomicBool::new(false);
    let started = Instant::now();
    let vocal = separator
        .separate(span, &mut Control::new(&cancel, |_| {}))
        .map_err(|error| error.to_string())?;
    let elapsed = started.elapsed().as_secs_f64();
    let length = (to - from) as f64 / f64::from(rate);

    println!(
        "{length:.1} s separated in {elapsed:.1} s (×{:.2} real time), peak RAM {}",
        elapsed / length.max(1e-9),
        memory::peak()
    );
    write_wav(Path::new(output), &vocal, rate)?;

    if let Some(compare) = option(&arguments, "--compare") {
        let reference = audio::decode(
            &std::fs::read(&compare).map_err(|error| error.to_string())?,
            20 * 60,
        )?;
        let fast = audio::resample_stereo(&reference, rate)?;
        let fast = &fast[(2 * from).min(fast.len())..(2 * to).min(fast.len())];

        println!(
            "bleed (quiet vs loud seconds): HTDemucs {:.1} dB, Mel-RoFormer {:.1} dB",
            bleed(fast, rate),
            bleed(&vocal, rate)
        );
    }

    Ok(())
}

fn bleed(stereo: &[f32], rate: u32) -> f64 {
    let mut levels: Vec<f64> = stereo
        .chunks(2 * rate as usize)
        .map(|second| {
            10.0 * (second
                .iter()
                .map(|value| f64::from(*value).powi(2))
                .sum::<f64>()
                / second.len().max(1) as f64)
                .max(1e-12)
                .log10()
        })
        .collect();

    levels.sort_by(f64::total_cmp);

    let at = |share: f64| levels[((levels.len() - 1) as f64 * share) as usize];

    at(0.1) - at(0.9)
}

fn write_wav(path: &Path, interleaved: &[f32], rate: u32) -> Result<(), String> {
    let spec = hound::WavSpec {
        channels: 2,
        sample_rate: rate,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };
    let mut writer = hound::WavWriter::create(path, spec).map_err(|error| error.to_string())?;

    for sample in interleaved {
        writer
            .write_sample((sample.clamp(-1.0, 1.0) * 32_767.0) as i16)
            .map_err(|error| error.to_string())?;
    }

    writer.finalize().map_err(|error| error.to_string())
}

fn seconds(arguments: &[String], name: &str) -> Option<f64> {
    option(arguments, name).and_then(|value| value.parse().ok())
}

fn option(arguments: &[String], name: &str) -> Option<String> {
    arguments
        .iter()
        .position(|argument| argument == name)
        .and_then(|index| arguments.get(index + 1))
        .cloned()
}

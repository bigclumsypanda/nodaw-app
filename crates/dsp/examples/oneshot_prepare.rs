use std::fs::File;
use std::io::BufReader;
use std::path::{Path, PathBuf};

use nodaw_dsp::sampler::wav::resample;

const RATE: u32 = 48_000;
const START_DB: f32 = -50.0;
const END_DB: f32 = -60.0;
const LEAD_IN_FRAMES: usize = 48;
const FADE_FRAMES: usize = 240;

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Job {
    input: PathBuf,
    output: PathBuf,
    #[serde(default = "default_peak")]
    peak_db: Option<f32>,
    #[serde(default)]
    gain_db: f32,
    #[serde(default = "default_max_seconds")]
    max_seconds: f32,
    #[serde(default = "default_bits")]
    bits: u16,
}

fn default_bits() -> u16 {
    24
}

fn default_peak() -> Option<f32> {
    Some(-1.0)
}

fn default_max_seconds() -> f32 {
    8.0
}

struct Audio {
    channels: usize,
    samples: Vec<f32>,
}

fn main() {
    let path = std::env::args()
        .nth(1)
        .expect("usage: oneshot_prepare <jobs.json>");
    let jobs: Vec<Job> = serde_json::from_str(&std::fs::read_to_string(&path).expect("jobs file"))
        .expect("jobs json");

    for job in jobs {
        let audio =
            decode(&job.input).unwrap_or_else(|error| panic!("{}: {error}", job.output.display()));
        let prepared = trim(collapse_mono(audio), job.max_seconds);
        let report = write(&prepared, &job.output, job.peak_db, job.gain_db, job.bits)
            .unwrap_or_else(|error| panic!("{}: {error}", job.output.display()));

        println!("{report}");
    }
}

fn decode(path: &Path) -> Result<Audio, String> {
    let extension = path
        .extension()
        .and_then(|extension| extension.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let (channels, rate, samples) = match extension.as_str() {
        "wav" => decode_wav(path)?,
        "flac" => decode_flac(path)?,
        "ogg" => decode_ogg(path)?,
        "mp3" => decode_mp3(path)?,
        other => return Err(format!("unsupported source format `{other}`")),
    };

    if channels == 0 || channels > 2 {
        return Err(format!(
            "{channels} channels; only mono and stereo sources are used"
        ));
    }

    let samples = if rate == RATE {
        samples
    } else {
        resample(&samples, channels, rate, RATE)?
    };

    Ok(Audio { channels, samples })
}

fn decode_wav(path: &Path) -> Result<(usize, u32, Vec<f32>), String> {
    let mut reader = hound::WavReader::open(path).map_err(|error| error.to_string())?;
    let spec = reader.spec();
    let samples: Vec<f32> = match spec.sample_format {
        hound::SampleFormat::Float => reader
            .samples::<f32>()
            .collect::<Result<_, _>>()
            .map_err(|error| error.to_string())?,
        hound::SampleFormat::Int => {
            let scale = (1u64 << (spec.bits_per_sample - 1)) as f32;

            reader
                .samples::<i32>()
                .map(|sample| sample.map(|value| value as f32 / scale))
                .collect::<Result<_, _>>()
                .map_err(|error| error.to_string())?
        }
    };

    Ok((usize::from(spec.channels), spec.sample_rate, samples))
}

fn decode_flac(path: &Path) -> Result<(usize, u32, Vec<f32>), String> {
    let mut reader = claxon::FlacReader::open(path).map_err(|error| error.to_string())?;
    let info = reader.streaminfo();
    let scale = (1u64 << (info.bits_per_sample - 1)) as f32;
    let samples = reader
        .samples()
        .map(|sample| sample.map(|value| value as f32 / scale))
        .collect::<Result<_, _>>()
        .map_err(|error| error.to_string())?;

    Ok((info.channels as usize, info.sample_rate, samples))
}

fn decode_ogg(path: &Path) -> Result<(usize, u32, Vec<f32>), String> {
    let file = File::open(path).map_err(|error| error.to_string())?;
    let mut reader = lewton::inside_ogg::OggStreamReader::new(BufReader::new(file))
        .map_err(|error| error.to_string())?;
    let channels = usize::from(reader.ident_hdr.audio_channels);
    let rate = reader.ident_hdr.audio_sample_rate;
    let mut samples = Vec::new();

    while let Some(packet) = reader
        .read_dec_packet_itl()
        .map_err(|error| error.to_string())?
    {
        samples.extend(packet.into_iter().map(|value| f32::from(value) / 32_768.0));
    }

    Ok((channels, rate, samples))
}

fn decode_mp3(path: &Path) -> Result<(usize, u32, Vec<f32>), String> {
    let bytes = std::fs::read(path).map_err(|error| error.to_string())?;
    let mut reader = nanomp3::SliceReader::<f32>::new(&bytes);
    let channels = reader.channels().ok_or("the MP3 has no audio")?.num() as usize;
    let rate = reader.sample_rate();
    let mut samples = Vec::new();

    while let Some(frame) = reader.read_frame().map_err(|error| format!("{error:?}"))? {
        samples.extend_from_slice(frame);
    }

    Ok((channels, rate, samples))
}

fn collapse_mono(audio: Audio) -> Audio {
    if audio.channels != 2 {
        return audio;
    }

    let peak = audio
        .samples
        .iter()
        .fold(0.0f32, |peak, sample| peak.max(sample.abs()));
    let difference = audio
        .samples
        .chunks(2)
        .fold(0.0f32, |most, frame| most.max((frame[0] - frame[1]).abs()));

    if difference > peak * 1.0e-4 {
        return audio;
    }

    Audio {
        channels: 1,
        samples: audio.samples.chunks(2).map(|frame| frame[0]).collect(),
    }
}

fn trim(audio: Audio, max_seconds: f32) -> Audio {
    let channels = audio.channels;
    let frame_peak = |frame: &[f32]| {
        frame
            .iter()
            .fold(0.0f32, |peak, sample| peak.max(sample.abs()))
    };
    let peaks: Vec<f32> = audio.samples.chunks(channels).map(frame_peak).collect();
    let peak = peaks.iter().copied().fold(0.0f32, f32::max);

    if peak <= 0.0 {
        return audio;
    }

    let start_level = peak * 10f32.powf(START_DB / 20.0);
    let end_level = peak * 10f32.powf(END_DB / 20.0);
    let start = peaks
        .iter()
        .position(|level| *level >= start_level)
        .unwrap_or(0)
        .saturating_sub(LEAD_IN_FRAMES);
    let last = peaks
        .iter()
        .rposition(|level| *level >= end_level)
        .unwrap_or(peaks.len() - 1);
    let end = (last + 1).min(start + (max_seconds * RATE as f32) as usize);
    let mut samples = audio.samples[start * channels..end * channels].to_vec();
    let frames = end - start;
    let fade = FADE_FRAMES.min(frames);

    for index in 0..fade {
        let gain = index as f32 / fade as f32;

        for channel in 0..channels {
            samples[(frames - 1 - index) * channels + channel] *= gain;
        }
    }

    Audio { channels, samples }
}

fn write(
    audio: &Audio,
    output: &Path,
    peak_db: Option<f32>,
    gain_db: f32,
    bits: u16,
) -> Result<String, String> {
    let peak = audio
        .samples
        .iter()
        .fold(0.0f32, |peak, sample| peak.max(sample.abs()));
    let gain = match peak_db {
        Some(target) if peak > 0.0 => 10f32.powf(target / 20.0) / peak,
        _ => 10f32.powf(gain_db / 20.0),
    };
    let peak_db = 20.0 * (peak * gain).max(1.0e-9).log10();
    let spec = hound::WavSpec {
        channels: audio.channels as u16,
        sample_rate: RATE,
        bits_per_sample: bits,
        sample_format: hound::SampleFormat::Int,
    };
    let scale = ((1u32 << (bits - 1)) - 1) as f32;

    if let Some(folder) = output.parent() {
        std::fs::create_dir_all(folder).map_err(|error| error.to_string())?;
    }

    let mut writer = hound::WavWriter::create(output, spec).map_err(|error| error.to_string())?;
    let mut energy = 0.0f64;

    for sample in &audio.samples {
        let value = (sample * gain).clamp(-1.0, 1.0);

        energy += f64::from(value).powi(2);
        writer
            .write_sample((value * scale) as i32)
            .map_err(|error| error.to_string())?;
    }

    writer.finalize().map_err(|error| error.to_string())?;

    let frames = audio.samples.len() / audio.channels;
    let rms_db = 10.0
        * (energy / audio.samples.len().max(1) as f64)
            .max(1e-12)
            .log10();

    Ok(serde_json::json!({ "output": output, "frames": frames, "channels": audio.channels, "seconds": frames as f64 / f64::from(RATE), "peakDb": (peak_db * 10.0).round() / 10.0, "rmsDb": (rms_db * 10.0).round() / 10.0 }).to_string())
}

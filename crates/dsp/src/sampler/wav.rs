use std::path::Path;

use rubato::audioadapter_buffers::owned::InterleavedOwned;
use rubato::{Fft, FixedSync, Resampler};

pub const MAX_SAMPLE_FRAMES: usize = 48_000 * 60;

pub struct SampleData {
    pub channels: u8,
    pub frames: usize,
    pub data: Vec<f32>,
}

impl SampleData {
    #[inline(always)]
    pub fn read(&self, frame: f64, channel: usize) -> f32 {
        if frame < 0.0 {
            return 0.0;
        }

        let channels = self.channels as usize;
        let channel = channel.min(channels - 1);
        let index = frame as isize;
        let fraction = (frame - index as f64) as f32;
        let at = |offset: isize| -> f32 {
            let position = index + offset;

            if position < 0 || position as usize >= self.frames {
                return 0.0;
            }

            self.data[position as usize * channels + channel]
        };
        let p0 = at(-1);
        let p1 = at(0);
        let p2 = at(1);
        let p3 = at(2);
        let a = -0.5 * p0 + 1.5 * p1 - 1.5 * p2 + 0.5 * p3;
        let b = p0 - 2.5 * p1 + 2.0 * p2 - 0.5 * p3;
        let c = -0.5 * p0 + 0.5 * p2;

        ((a * fraction + b) * fraction + c) * fraction + p1
    }
}

pub fn load_wav(path: &Path, target_rate: u32) -> Result<SampleData, String> {
    let reader =
        hound::WavReader::open(path).map_err(|error| format!("cannot open sample: {error}"))?;

    decode(reader, path, target_rate)
}

pub fn decode_wav_bytes(bytes: &[u8], label: &str, target_rate: u32) -> Result<SampleData, String> {
    let reader = hound::WavReader::new(std::io::Cursor::new(bytes))
        .map_err(|error| format!("cannot open sample `{label}`: {error}"))?;

    decode(reader, Path::new(label), target_rate)
}

fn decode<R: std::io::Read>(
    mut reader: hound::WavReader<R>,
    path: &Path,
    target_rate: u32,
) -> Result<SampleData, String> {
    let spec = reader.spec();

    if spec.channels == 0 || spec.channels > 2 {
        return Err(format!(
            "sample `{}` must be mono or stereo, got {} channels",
            path.display(),
            spec.channels
        ));
    }

    if spec.sample_rate == 0 {
        return Err(format!("sample `{}` has no sample rate", path.display()));
    }

    let channels = spec.channels as usize;
    let source_frames = reader.len() as usize / channels;

    if source_frames == 0 || source_frames > MAX_SAMPLE_FRAMES {
        return Err(format!(
            "sample `{}` must hold 1..{MAX_SAMPLE_FRAMES} frames",
            path.display()
        ));
    }

    let mut samples: Vec<f32> = Vec::with_capacity(source_frames * channels);

    match spec.sample_format {
        hound::SampleFormat::Float => {
            for sample in reader.samples::<f32>() {
                samples.push(sample.map_err(|error| format!("sample read: {error}"))?);
            }
        }
        hound::SampleFormat::Int => {
            let bits = spec.bits_per_sample;

            if bits <= 8 {
                for sample in reader.samples::<i8>() {
                    samples.push(
                        sample.map_err(|error| format!("sample read: {error}"))? as f32 / 128.0,
                    );
                }
            } else if bits <= 16 {
                for sample in reader.samples::<i16>() {
                    samples.push(
                        sample.map_err(|error| format!("sample read: {error}"))? as f32 / 32_768.0,
                    );
                }
            } else if bits <= 24 {
                for sample in reader.samples::<i32>() {
                    samples.push(
                        sample.map_err(|error| format!("sample read: {error}"))? as f32
                            / 8_388_608.0,
                    );
                }
            } else {
                for sample in reader.samples::<i32>() {
                    samples.push(
                        sample.map_err(|error| format!("sample read: {error}"))? as f32
                            / 2_147_483_648.0,
                    );
                }
            }
        }
    }

    let decoded_frames = samples.len() / channels;

    if spec.sample_rate == target_rate {
        return Ok(SampleData {
            channels: spec.channels as u8,
            frames: decoded_frames,
            data: samples,
        });
    }

    let data = resample(&samples, channels, spec.sample_rate, target_rate)?;
    let output_frames = data.len() / channels;

    if output_frames > MAX_SAMPLE_FRAMES {
        return Err(format!(
            "sample `{}` is too long after resampling",
            path.display()
        ));
    }

    Ok(SampleData {
        channels: spec.channels as u8,
        frames: output_frames,
        data,
    })
}

pub fn resample(samples: &[f32], channels: usize, from: u32, to: u32) -> Result<Vec<f32>, String> {
    let frames = samples.len() / channels;

    if frames == 0 {
        return Ok(Vec::new());
    }

    let input: Vec<f64> = samples.iter().map(|&sample| sample as f64).collect();
    let adapter = InterleavedOwned::new_from(input, channels, frames)
        .map_err(|error| format!("resample input: {error}"))?;
    let mut resampler =
        Fft::<f64>::new(from as usize, to as usize, 1024, channels, FixedSync::Both)
            .map_err(|error| format!("resampler: {error}"))?;
    let output = resampler
        .process_all(&adapter, frames, None)
        .map_err(|error| format!("resample: {error}"))?;

    Ok(output
        .take_data()
        .into_iter()
        .map(|sample| sample as f32)
        .collect())
}

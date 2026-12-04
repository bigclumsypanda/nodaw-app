use std::path::Path;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum WavSampleFormat {
    I16,
    I24,
    F32,
}

pub fn encode_wav_16(samples: &[f32], sample_rate: u32, loop_frames: Option<u32>) -> Vec<u8> {
    encode_wav(
        samples,
        sample_rate,
        loop_frames,
        None,
        WavSampleFormat::I16,
    )
}

pub fn encode_wav_16_with_info(
    samples: &[f32],
    sample_rate: u32,
    loop_frames: Option<u32>,
    comments: Option<&str>,
) -> Vec<u8> {
    encode_wav(
        samples,
        sample_rate,
        loop_frames,
        comments,
        WavSampleFormat::I16,
    )
}

pub fn encode_wav(
    samples: &[f32],
    sample_rate: u32,
    loop_frames: Option<u32>,
    comments: Option<&str>,
    format: WavSampleFormat,
) -> Vec<u8> {
    let bytes_per_sample = match format {
        WavSampleFormat::I16 => 2u32,
        WavSampleFormat::I24 => 3,
        WavSampleFormat::F32 => 4,
    };
    let data_bytes = samples.len() as u32 * bytes_per_sample;
    let smpl_bytes = if loop_frames.is_some() { 8u32 + 60 } else { 0 };
    let icmt_payload = comments.map(icmt_payload);
    let icmt_bytes = icmt_payload
        .as_ref()
        .map(|payload| 8u32 + 4 + 8 + payload.len() as u32)
        .unwrap_or(0);
    let riff_size = 4u32 + (8 + 16) + smpl_bytes + icmt_bytes + (8 + data_bytes);
    let mut out = Vec::with_capacity(12 + riff_size as usize);

    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&riff_size.to_le_bytes());
    out.extend_from_slice(b"WAVE");

    let bits = (bytes_per_sample * 8) as u16;
    let block_align = (bytes_per_sample * 2) as u16;
    let audio_format = if format == WavSampleFormat::F32 {
        3u16
    } else {
        1u16
    };

    out.extend_from_slice(b"fmt ");
    out.extend_from_slice(&16u32.to_le_bytes());
    out.extend_from_slice(&audio_format.to_le_bytes());
    out.extend_from_slice(&2u16.to_le_bytes());
    out.extend_from_slice(&sample_rate.to_le_bytes());
    out.extend_from_slice(&(sample_rate * u32::from(block_align)).to_le_bytes());
    out.extend_from_slice(&block_align.to_le_bytes());
    out.extend_from_slice(&bits.to_le_bytes());

    if let Some(loop_frames) = loop_frames {
        out.extend_from_slice(b"smpl");
        out.extend_from_slice(&60u32.to_le_bytes());
        out.extend_from_slice(&0u32.to_le_bytes());
        out.extend_from_slice(&0u32.to_le_bytes());
        out.extend_from_slice(&(1_000_000_000u32 / sample_rate).to_le_bytes());
        out.extend_from_slice(&60u32.to_le_bytes());
        out.extend_from_slice(&0u32.to_le_bytes());
        out.extend_from_slice(&0u32.to_le_bytes());
        out.extend_from_slice(&0u32.to_le_bytes());
        out.extend_from_slice(&1u32.to_le_bytes());
        out.extend_from_slice(&0u32.to_le_bytes());
        out.extend_from_slice(&0u32.to_le_bytes());
        out.extend_from_slice(&0u32.to_le_bytes());
        out.extend_from_slice(&0u32.to_le_bytes());
        out.extend_from_slice(&loop_frames.to_le_bytes()); // end (exclusive: the first sample after the loop, as importers such as Godot expect)
        out.extend_from_slice(&0u32.to_le_bytes());
        out.extend_from_slice(&0u32.to_le_bytes());
    }

    if let Some(payload) = &icmt_payload {
        let list_size = 4u32 + 8 + payload.len() as u32;

        out.extend_from_slice(b"LIST");
        out.extend_from_slice(&list_size.to_le_bytes());
        out.extend_from_slice(b"INFO");
        out.extend_from_slice(b"ICMT");
        out.extend_from_slice(&(payload.len() as u32).to_le_bytes());
        out.extend_from_slice(payload);
    }

    out.extend_from_slice(b"data");
    out.extend_from_slice(&data_bytes.to_le_bytes());

    match format {
        WavSampleFormat::I16 => {
            for value in quantize_i16(samples) {
                out.extend_from_slice(&value.to_le_bytes());
            }
        }
        WavSampleFormat::I24 => {
            for value in quantize_i24(samples) {
                let bytes = (value as u32).to_le_bytes();

                out.extend_from_slice(&bytes[0..3]);
            }
        }
        WavSampleFormat::F32 => {
            for sample in samples {
                out.extend_from_slice(&sample.to_le_bytes());
            }
        }
    }

    out
}

fn icmt_payload(comments: &str) -> Vec<u8> {
    let cleaned: String = comments
        .chars()
        .map(|character| if character == '\0' { ' ' } else { character })
        .collect();
    let mut payload = cleaned.trim().as_bytes().to_vec();

    payload.push(0);

    if payload.len() % 2 == 1 {
        payload.push(0);
    }

    payload
}

pub fn append_info_comment(path: &Path, comments: &str) -> Result<(), String> {
    use std::io::{Read, Seek, SeekFrom, Write};

    let payload = icmt_payload(comments);
    let mut file = std::fs::OpenOptions::new()
        .read(true)
        .write(true)
        .open(path)
        .map_err(|error| format!("cannot open {}: {error}", path.display()))?;
    let length = file
        .metadata()
        .map_err(|error| format!("cannot stat {}: {error}", path.display()))?
        .len();

    if length < 12 {
        return Err(format!("{} is not a RIFF file", path.display()));
    }

    let mut header = [0u8; 12];

    file.seek(SeekFrom::Start(0))
        .and_then(|_| file.read_exact(&mut header))
        .map_err(|error| format!("cannot read {}: {error}", path.display()))?;

    if &header[0..4] != b"RIFF" || &header[8..12] != b"WAVE" {
        return Err(format!("{} is not a RIFF/WAVE file", path.display()));
    }

    let riff_size = u32::from_le_bytes([header[4], header[5], header[6], header[7]]);
    let list_size = 4u32
        .checked_add(8)
        .and_then(|size| size.checked_add(payload.len() as u32))
        .ok_or_else(|| "ICMT chunk is too large".to_string())?;
    let new_riff_size = riff_size
        .checked_add(8 + list_size)
        .ok_or_else(|| "RIFF size overflow".to_string())?;

    file.seek(SeekFrom::Start(4))
        .and_then(|_| file.write_all(&new_riff_size.to_le_bytes()))
        .map_err(|error| format!("cannot update {}: {error}", path.display()))?;
    file.seek(SeekFrom::End(0))
        .and_then(|_| file.write_all(b"LIST"))
        .and_then(|_| file.write_all(&list_size.to_le_bytes()))
        .and_then(|_| file.write_all(b"INFO"))
        .and_then(|_| file.write_all(b"ICMT"))
        .and_then(|_| file.write_all(&(payload.len() as u32).to_le_bytes()))
        .and_then(|_| file.write_all(&payload))
        .map_err(|error| format!("cannot append to {}: {error}", path.display()))?;

    Ok(())
}

pub fn quantize_i16(samples: &[f32]) -> Vec<i16> {
    let mut random = DitherRandom::new();

    samples
        .iter()
        .map(|sample| quantize(*sample, 32_767.0, &mut random) as i16)
        .collect()
}

pub fn quantize_i24(samples: &[f32]) -> Vec<i32> {
    let mut random = DitherRandom::new();

    samples
        .iter()
        .map(|sample| quantize(*sample, 8_388_607.0, &mut random))
        .collect()
}

pub fn quantized_samples(samples: &[f32]) -> Vec<f32> {
    quantize_i16(samples)
        .into_iter()
        .map(|value| value as f32 / 32_767.0)
        .collect()
}

pub fn quantized_samples_24(samples: &[f32]) -> Vec<f32> {
    quantize_i24(samples)
        .into_iter()
        .map(|value| value as f32 / 8_388_607.0)
        .collect()
}

struct DitherRandom {
    state: u32,
}

impl DitherRandom {
    fn new() -> Self {
        Self { state: 0x9e37_79b9 }
    }

    fn next(&mut self) -> f32 {
        self.state ^= self.state << 13;
        self.state ^= self.state >> 17;
        self.state ^= self.state << 5;

        (self.state >> 8) as f32 / 16_777_216.0
    }
}

fn quantize(sample: f32, scale: f32, random: &mut DitherRandom) -> i32 {
    let dither = random.next() - random.next();
    let scaled = sample * scale + dither;

    scaled.round().clamp(-scale - 1.0, scale) as i32
}

use std::io::Cursor;
use std::sync::atomic::{AtomicBool, Ordering};

#[derive(Debug, Clone)]
pub struct Decoded {
    pub samples: Vec<f32>,
    pub rate: u32,
}

impl Decoded {
    pub fn seconds(&self) -> f64 {
        self.samples.len() as f64 / 2.0 / f64::from(self.rate.max(1))
    }
}

pub fn format_of(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(b"RIFF") {
        Some("wav")
    } else if bytes.starts_with(b"fLaC") {
        Some("flac")
    } else if bytes.starts_with(b"OggS") {
        Some("ogg")
    } else if nanomp3::detect(bytes) {
        Some("mp3")
    } else {
        None
    }
}

const RATES: std::ops::RangeInclusive<u32> = 8_000..=192_000;
const MAX_CHANNELS: usize = 8;
const CANCEL_EVERY: usize = 1 << 16;

pub fn decode(bytes: &[u8], max_seconds: usize) -> Result<Decoded, String> {
    decode_cancellable(bytes, max_seconds, &AtomicBool::new(false))
}

pub fn decode_cancellable(
    bytes: &[u8],
    max_seconds: usize,
    cancel: &AtomicBool,
) -> Result<Decoded, String> {
    let decoded = match format_of(bytes) {
        Some("wav") => decode_wav(bytes, max_seconds, cancel),
        Some("flac") => decode_flac(bytes, max_seconds, cancel),
        Some("ogg") => decode_ogg(bytes, max_seconds, cancel),
        Some(_) => decode_mp3(bytes, max_seconds, cancel),
        None => Err("unsupported audio: use WAV, FLAC, Ogg Vorbis or MP3".to_owned()),
    }?;

    if decoded.samples.is_empty() {
        return Err("the file has no audio".into());
    }

    Ok(decoded)
}

pub fn resample_stereo(decoded: &Decoded, rate: u32) -> Result<Vec<f32>, String> {
    if decoded.rate == rate {
        return Ok(decoded.samples.clone());
    }

    nodaw_dsp::sampler::wav::resample(&decoded.samples, 2, decoded.rate, rate)
}

struct StereoSink<'a> {
    samples: Vec<f32>,
    channels: usize,
    rate: u32,
    max_frames: usize,
    max_seconds: usize,
    cancel: &'a AtomicBool,
    pending: Vec<f32>,
}

impl<'a> StereoSink<'a> {
    fn new(
        rate: u32,
        channels: usize,
        max_seconds: usize,
        cancel: &'a AtomicBool,
    ) -> Result<Self, String> {
        if !RATES.contains(&rate) {
            return Err(format!(
                "the file declares an unusable sample rate ({rate} Hz)"
            ));
        }

        if !(1..=MAX_CHANNELS).contains(&channels) {
            return Err(format!("the file declares {channels} channels"));
        }

        Ok(Self {
            samples: Vec::new(),
            channels,
            rate,
            max_frames: max_seconds.saturating_mul(rate as usize),
            max_seconds,
            cancel,
            pending: Vec::with_capacity(channels),
        })
    }

    fn expect_frames(&self, frames: u64) -> Result<(), String> {
        if frames > self.max_frames as u64 {
            return Err(self.too_long());
        }

        Ok(())
    }

    fn push(&mut self, sample: f32) -> Result<(), String> {
        self.pending.push(sample);

        if self.pending.len() < self.channels {
            return Ok(());
        }

        let frame = [
            self.pending[0],
            *self.pending.get(1).unwrap_or(&self.pending[0]),
        ];

        self.pending.clear();
        self.samples.extend_from_slice(&frame);

        let frames = self.samples.len() / 2;

        if frames > self.max_frames {
            return Err(self.too_long());
        }

        if frames.is_multiple_of(CANCEL_EVERY) && self.cancel.load(Ordering::Relaxed) {
            return Err("cancelled".into());
        }

        Ok(())
    }

    fn too_long(&self) -> String {
        format!("the audio is longer than {} minutes", self.max_seconds / 60)
    }

    fn finish(self) -> Decoded {
        Decoded {
            samples: self.samples,
            rate: self.rate,
        }
    }
}

fn decode_wav(bytes: &[u8], max_seconds: usize, cancel: &AtomicBool) -> Result<Decoded, String> {
    let mut reader =
        hound::WavReader::new(Cursor::new(bytes)).map_err(|error| error.to_string())?;
    let spec = reader.spec();
    let mut sink = StereoSink::new(
        spec.sample_rate,
        usize::from(spec.channels),
        max_seconds,
        cancel,
    )?;

    sink.expect_frames(u64::from(reader.duration()))?;

    match spec.sample_format {
        hound::SampleFormat::Float => {
            for sample in reader.samples::<f32>() {
                sink.push(sample.map_err(|error| error.to_string())?)?;
            }
        }
        hound::SampleFormat::Int => {
            if !(1..=32).contains(&spec.bits_per_sample) {
                return Err(format!(
                    "the WAV declares {} bits per sample",
                    spec.bits_per_sample
                ));
            }

            let scale = 1.0 / (1u64 << (spec.bits_per_sample - 1)) as f32;

            for sample in reader.samples::<i32>() {
                sink.push(sample.map_err(|error| error.to_string())? as f32 * scale)?;
            }
        }
    }

    Ok(sink.finish())
}

fn decode_flac(bytes: &[u8], max_seconds: usize, cancel: &AtomicBool) -> Result<Decoded, String> {
    let mut reader =
        claxon::FlacReader::new(Cursor::new(bytes)).map_err(|error| error.to_string())?;
    let info = reader.streaminfo();
    let mut sink = StereoSink::new(
        info.sample_rate,
        info.channels as usize,
        max_seconds,
        cancel,
    )?;

    if let Some(frames) = info.samples {
        sink.expect_frames(frames)?;
    }

    let scale = 1.0 / (1u64 << (info.bits_per_sample.clamp(1, 32) - 1)) as f32;

    for sample in reader.samples() {
        sink.push(sample.map_err(|error| error.to_string())? as f32 * scale)?;
    }

    Ok(sink.finish())
}

fn decode_ogg(bytes: &[u8], max_seconds: usize, cancel: &AtomicBool) -> Result<Decoded, String> {
    let mut reader = lewton::inside_ogg::OggStreamReader::new(Cursor::new(bytes))
        .map_err(|error| error.to_string())?;
    let mut sink = StereoSink::new(
        reader.ident_hdr.audio_sample_rate,
        usize::from(reader.ident_hdr.audio_channels),
        max_seconds,
        cancel,
    )?;

    while let Some(packet) = reader
        .read_dec_packet_itl()
        .map_err(|error| error.to_string())?
    {
        for sample in packet {
            sink.push(f32::from(sample) / 32_768.0)?;
        }
    }

    Ok(sink.finish())
}

fn decode_mp3(bytes: &[u8], max_seconds: usize, cancel: &AtomicBool) -> Result<Decoded, String> {
    let mut reader = nanomp3::SliceReader::<f32>::new(bytes);
    let channels = reader.channels().ok_or("the MP3 has no audio")?;
    let mut sink = StereoSink::new(
        reader.sample_rate(),
        channels.num() as usize,
        max_seconds,
        cancel,
    )?;

    if let Some(frames) = reader.total_samples() {
        sink.expect_frames(frames)?;
    }

    while let Some(frame) = reader.read_frame().map_err(|error| format!("{error:?}"))? {
        for sample in frame {
            sink.push(*sample)?;
        }
    }

    Ok(sink.finish())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn content_decides_the_format_and_mono_doubles() {
        let spec = hound::WavSpec {
            channels: 1,
            sample_rate: 22_050,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        };
        let mut bytes = Cursor::new(Vec::new());
        let mut writer = hound::WavWriter::new(&mut bytes, spec).expect("writer");

        for n in 0..2205 {
            writer
                .write_sample(((n as f32 * 0.1).sin() * 8000.0) as i16)
                .expect("sample");
        }

        writer.finalize().expect("finalize");

        let bytes = bytes.into_inner();
        let decoded = decode(&bytes, 60).expect("wav");

        assert_eq!(format_of(&bytes), Some("wav"));
        assert_eq!((decoded.rate, decoded.samples.len()), (22_050, 4410));
        assert_eq!(decoded.samples[2], decoded.samples[3]);
        assert!(decode(b"not audio", 60).is_err());
        assert!(decode(&bytes, 0).is_err());
    }

    #[test]
    fn a_file_longer_than_the_limit_or_with_an_impossible_header_is_refused_before_decoding() {
        let wav = |rate: u32, channels: u16, frames: usize| {
            let spec = hound::WavSpec {
                channels,
                sample_rate: rate,
                bits_per_sample: 16,
                sample_format: hound::SampleFormat::Int,
            };
            let mut bytes = Cursor::new(Vec::new());
            let mut writer = hound::WavWriter::new(&mut bytes, spec).expect("writer");

            for _ in 0..frames * usize::from(channels) {
                writer.write_sample(0i16).expect("sample");
            }

            writer.finalize().expect("finalize");
            bytes.into_inner()
        };
        let cancelled = AtomicBool::new(true);

        assert!(decode(&wav(8_000, 1, 8_000 * 61), 60)
            .is_err_and(|error| error.contains("longer than 1 minutes")));
        assert!(decode(&wav(4_000, 1, 400), 60).is_err_and(|error| error.contains("sample rate")));
        assert!(decode(&wav(8_000, 1, 1 << 17), 60).is_ok());
        assert!(decode_cancellable(&wav(8_000, 1, 1 << 17), 60, &cancelled)
            .is_err_and(|error| error == "cancelled"));
    }
}

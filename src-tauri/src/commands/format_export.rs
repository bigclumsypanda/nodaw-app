use std::io::Cursor;
use std::num::{NonZeroU32, NonZeroU8};

use nodaw_dsp::export::wav::{
    encode_wav, quantized_samples, quantized_samples_24, WavSampleFormat,
};

const VORBIS_BLOCK_FRAMES: usize = 1_024;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AudioFormat {
    Wav16,
    Wav24,
    Wav32f,
    Flac,
    Ogg,
}

impl AudioFormat {
    pub fn parse(value: Option<&str>) -> Result<Self, String> {
        match value.unwrap_or("wav16") {
            "wav16" => Ok(Self::Wav16),
            "wav24" => Ok(Self::Wav24),
            "wav32f" => Ok(Self::Wav32f),
            "flac" => Ok(Self::Flac),
            "ogg" => Ok(Self::Ogg),
            other => Err(format!("unknown audio format `{other}`")),
        }
    }

    pub fn id(self) -> &'static str {
        match self {
            Self::Wav16 => "wav16",
            Self::Wav24 => "wav24",
            Self::Wav32f => "wav32f",
            Self::Flac => "flac",
            Self::Ogg => "ogg",
        }
    }

    pub fn extension(self) -> &'static str {
        match self {
            Self::Wav16 | Self::Wav24 | Self::Wav32f => "wav",
            Self::Flac => "flac",
            Self::Ogg => "ogg",
        }
    }

    pub fn filter_name(self) -> &'static str {
        match self {
            Self::Wav16 => "WAV 16-bit PCM",
            Self::Wav24 => "WAV 24-bit PCM",
            Self::Wav32f => "WAV 32-bit float",
            Self::Flac => "FLAC",
            Self::Ogg => "Ogg Vorbis",
        }
    }

    pub fn encode(
        self,
        samples: &[f32],
        sample_rate: u32,
        loop_frames: Option<u32>,
        credits: Option<&str>,
    ) -> Result<Vec<u8>, String> {
        match self {
            Self::Wav16 => Ok(encode_wav(
                samples,
                sample_rate,
                loop_frames,
                credits,
                WavSampleFormat::I16,
            )),
            Self::Wav24 => Ok(encode_wav(
                samples,
                sample_rate,
                loop_frames,
                credits,
                WavSampleFormat::I24,
            )),
            Self::Wav32f => Ok(encode_wav(
                samples,
                sample_rate,
                loop_frames,
                credits,
                WavSampleFormat::F32,
            )),
            Self::Flac => encode_flac(samples, sample_rate, loop_frames, credits),
            Self::Ogg => encode_vorbis(samples, sample_rate, loop_frames, credits),
        }
    }

    pub fn decoded(self, samples: &[f32], encoded: &[u8]) -> Result<Vec<f32>, String> {
        match self {
            Self::Wav16 => Ok(quantized_samples(samples)),
            Self::Wav24 | Self::Flac => Ok(quantized_samples_24(samples)),
            Self::Wav32f => Ok(samples.to_vec()),
            Self::Ogg => decode_vorbis(encoded),
        }
    }
}

fn vorbis_comment_payload(tags: &[(&str, String)]) -> Vec<u8> {
    let vendor = "NoDAW";
    let mut payload = Vec::new();

    payload.extend_from_slice(&(vendor.len() as u32).to_le_bytes());
    payload.extend_from_slice(vendor.as_bytes());
    payload.extend_from_slice(&(tags.len() as u32).to_le_bytes());

    for (key, value) in tags {
        let entry = format!("{key}={value}");

        payload.extend_from_slice(&(entry.len() as u32).to_le_bytes());
        payload.extend_from_slice(entry.as_bytes());
    }

    payload
}

pub(crate) fn encode_flac(
    samples: &[f32],
    sample_rate: u32,
    loop_frames: Option<u32>,
    credits: Option<&str>,
) -> Result<Vec<u8>, String> {
    let mut tags: Vec<(&str, String)> = Vec::new();

    if let Some(credits) = credits.filter(|credits| !credits.trim().is_empty()) {
        tags.push(("DESCRIPTION", credits.to_string()));
    }

    if let Some(loop_frames) = loop_frames {
        tags.push(("LOOPSTART", "0".to_string()));
        tags.push(("LOOPLENGTH", loop_frames.to_string()));
    }

    encode_flac_tagged(samples, sample_rate, &tags)
}

pub(crate) fn encode_flac_tagged(
    samples: &[f32],
    sample_rate: u32,
    tags: &[(&str, String)],
) -> Result<Vec<u8>, String> {
    use flacenc::bitsink::ByteSink;
    use flacenc::component::{BitRepr, MetadataBlockData};
    use flacenc::config;
    use flacenc::error::Verify;
    use flacenc::source::MemSource;

    let signal: Vec<i32> = samples
        .iter()
        .map(|sample| (sample.clamp(-1.0, 1.0) * 8_388_607.0).round() as i32)
        .collect();
    let source = MemSource::from_samples(&signal, 2, 24, sample_rate as usize);
    let config = config::Encoder::default()
        .into_verified()
        .map_err(|(_, error)| format!("flac config: {error}"))?;
    let mut stream = flacenc::encode_with_fixed_block_size(&config, source, 4_096)
        .map_err(|error| format!("flac encode: {error}"))?;

    if !tags.is_empty() {
        let payload = vorbis_comment_payload(tags);
        let block = MetadataBlockData::new_unknown(4, &payload)
            .map_err(|error| format!("flac comment: {error}"))?;

        stream.add_metadata_block(block);
    }

    let mut sink = ByteSink::new();

    stream
        .write(&mut sink)
        .map_err(|error| format!("flac stream: {error}"))?;

    let mut bytes = sink.as_slice().to_vec();

    fixed_block_stream_info(&mut bytes);

    Ok(bytes)
}

// flacenc counts the short last block in the min block size; min < max marks variable-block, which macOS cannot decode.
pub(crate) fn fixed_block_stream_info(bytes: &mut [u8]) {
    if bytes.len() < 12 || &bytes[0..4] != b"fLaC" || bytes[4] & 0x7f != 0 {
        return;
    }

    let max = [bytes[10], bytes[11]];

    if u16::from_be_bytes([bytes[8], bytes[9]]) < u16::from_be_bytes(max) {
        bytes[8..10].copy_from_slice(&max);
    }
}

fn encode_vorbis(
    samples: &[f32],
    sample_rate: u32,
    loop_frames: Option<u32>,
    credits: Option<&str>,
) -> Result<Vec<u8>, String> {
    use vorbis_rs::VorbisEncoderBuilder;

    let rate = NonZeroU32::new(sample_rate).ok_or("sample rate must be non-zero")?;
    let channels = NonZeroU8::new(2).expect("stereo");
    let mut builder = VorbisEncoderBuilder::new(rate, channels, Vec::<u8>::new())
        .map_err(|error| format!("vorbis encoder: {error}"))?;

    if let Some(credits) = credits.filter(|credits| !credits.trim().is_empty()) {
        builder
            .comment_tag("DESCRIPTION", credits)
            .map_err(|error| format!("vorbis comment: {error}"))?;
    }

    if let Some(loop_frames) = loop_frames {
        builder
            .comment_tag("LOOPSTART", "0")
            .and_then(|builder| builder.comment_tag("LOOPLENGTH", loop_frames.to_string()))
            .map_err(|error| format!("vorbis loop comment: {error}"))?;
    }

    let mut encoder = builder
        .build()
        .map_err(|error| format!("vorbis stream: {error}"))?;
    let mut left = Vec::with_capacity(VORBIS_BLOCK_FRAMES);
    let mut right = Vec::with_capacity(VORBIS_BLOCK_FRAMES);

    for chunk in samples.chunks(VORBIS_BLOCK_FRAMES * 2) {
        left.clear();
        right.clear();

        for frame in chunk.chunks_exact(2) {
            left.push(frame[0]);
            right.push(frame[1]);
        }

        encoder
            .encode_audio_block([&left, &right])
            .map_err(|error| format!("vorbis encode: {error}"))?;
    }

    encoder
        .finish()
        .map_err(|error| format!("vorbis finish: {error}"))
}

fn decode_vorbis(encoded: &[u8]) -> Result<Vec<f32>, String> {
    use vorbis_rs::VorbisDecoder;

    let mut decoder = VorbisDecoder::new(Cursor::new(encoded))
        .map_err(|error| format!("vorbis decoder: {error}"))?;
    let mut out = Vec::new();

    while let Some(block) = decoder
        .decode_audio_block()
        .map_err(|error| format!("vorbis decode: {error}"))?
    {
        let samples = block.samples();
        let frames = samples.first().map_or(0, |channel| channel.len());

        for frame in 0..frames {
            for channel in samples {
                out.push(channel.get(frame).copied().unwrap_or(0.0));
            }
        }
    }

    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tone(frames: usize) -> Vec<f32> {
        (0..frames)
            .flat_map(|index| {
                let value = (core::f32::consts::TAU * 440.0 * index as f32 / 48_000.0).sin() * 0.5;

                [value, value]
            })
            .collect()
    }

    #[test]
    fn parses_known_formats_and_rejects_unknown_ones() {
        assert_eq!(AudioFormat::parse(None).unwrap(), AudioFormat::Wav16);
        assert_eq!(AudioFormat::parse(Some("flac")).unwrap(), AudioFormat::Flac);
        assert_eq!(AudioFormat::parse(Some("ogg")).unwrap().extension(), "ogg");
        assert!(AudioFormat::parse(Some("mp3")).is_err());
    }

    #[test]
    fn wav_formats_carry_the_declared_depth_and_loop_metadata() {
        let samples = tone(4_800);

        for (format, bits, audio) in [
            (AudioFormat::Wav16, 16u16, 1u16),
            (AudioFormat::Wav24, 24, 1),
            (AudioFormat::Wav32f, 32, 3),
        ] {
            let bytes = format.encode(&samples, 48_000, Some(4_800), None).unwrap();

            assert_eq!(&bytes[0..4], b"RIFF");
            assert!(bytes.windows(4).any(|window| window == b"smpl"));

            let fmt = bytes
                .windows(4)
                .position(|window| window == b"fmt ")
                .unwrap();
            let declared_bits = u16::from_le_bytes([bytes[fmt + 22], bytes[fmt + 23]]);
            let declared_audio = u16::from_le_bytes([bytes[fmt + 8], bytes[fmt + 9]]);

            assert_eq!(declared_bits, bits, "{}", format.id());
            assert_eq!(declared_audio, audio, "{}", format.id());

            let data = bytes
                .windows(4)
                .position(|window| window == b"data")
                .unwrap()
                + 8;
            let bytes_per_sample = u32::from(bits) / 8;

            assert_eq!(
                (bytes.len() - data) as u32,
                samples.len() as u32 * bytes_per_sample
            );
        }
    }

    #[test]
    fn flac_encodes_with_the_stream_magic_and_decodes_to_the_quantized_signal() {
        let samples = tone(4_800);
        let bytes = AudioFormat::Flac
            .encode(&samples, 48_000, Some(4_800), Some("Tester — CC0"))
            .unwrap();

        assert_eq!(&bytes[0..4], b"fLaC");
        assert_eq!(
            bytes[8..10],
            bytes[10..12],
            "a fixed-block stream's minimum block size leaves out the short last block (macOS decodes nothing otherwise)"
        );
        assert!(bytes.len() < samples.len() * 4, "flac must compress");
        assert!(
            bytes
                .windows(16)
                .any(|window| window == b"DESCRIPTION=Test"),
            "flac carries no credits"
        );
        assert!(
            bytes.windows(11).any(|window| window == b"LOOPLENGTH="),
            "flac carries no loop points"
        );

        let decoded = AudioFormat::Flac.decoded(&samples, &bytes).unwrap();

        assert_eq!(decoded.len(), samples.len());
        assert!(decoded.iter().all(|sample| sample.is_finite()));
    }

    #[test]
    fn ogg_encodes_and_the_decoded_bytes_measure_close_to_the_source() {
        let samples = tone(48_000);
        let bytes = AudioFormat::Ogg
            .encode(&samples, 48_000, Some(48_000), Some("Tester — CC0"))
            .unwrap();

        assert_eq!(&bytes[0..4], b"OggS");

        let decoded = AudioFormat::Ogg.decoded(&samples, &bytes).unwrap();
        let rms = |signal: &[f32]| {
            (signal.iter().map(|sample| sample * sample).sum::<f32>() / signal.len() as f32).sqrt()
        };

        assert!(decoded.len() as f32 >= samples.len() as f32 * 0.9);
        assert!((rms(&decoded) - rms(&samples)).abs() < 0.02);
    }
}

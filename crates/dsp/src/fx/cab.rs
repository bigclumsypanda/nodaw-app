use std::collections::HashMap;
use std::sync::{Arc, Mutex, OnceLock};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::dsp::biquad::Biquad;
use crate::dsp::convolution::{Convolver, Impulse};
use crate::dsp::gain_from_db;
use crate::plan::INTERNAL_SAMPLE_RATE;
use crate::sampler::wav::resample;
use crate::traits::Effect;

pub const CAB: &str = "cab";

pub const MAX_IR_TAPS: usize = 16_384;
pub const MAX_IR_BYTES: usize = 16 << 20;
const MAX_SOURCE_SECONDS: f64 = 1.5;
const SILENT: f32 = 1.0e-6;
const PRE_ROLL: usize = 8;
const FADE_TAPS: usize = 480;
const BLOCK: usize = 512;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct CabParams {
    pub path: String,
    pub gain_db: f32,
    pub low_cut_hz: f32,
    pub high_cut_hz: f32,
    pub stereo: bool,
    pub mix: f32,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../../src/Application/Audio/Types/")]
pub struct CabInfo {
    pub channels: u8,
    pub length_ms: f32,
    pub truncated: bool,
}

struct Prepared {
    impulses: Vec<Arc<Impulse>>,
    info: CabInfo,
}

pub struct CabLibrary;

impl CabLibrary {
    pub fn register(path: &str, bytes: &[u8], trim: bool) -> Result<CabInfo, String> {
        let prepared = Arc::new(prepare(bytes, trim)?);
        let info = prepared.info.clone();
        Self::store().insert(path.to_string(), prepared);
        Ok(info)
    }

    pub fn unregister(path: &str) -> bool {
        Self::store().remove(path).is_some()
    }

    pub fn is_registered(path: &str) -> bool {
        Self::store().contains_key(path)
    }

    fn get(path: &str) -> Result<Arc<Prepared>, String> {
        Self::store()
            .get(path)
            .cloned()
            .ok_or_else(|| format!("cabinet IR `{path}` is not registered"))
    }

    fn store() -> std::sync::MutexGuard<'static, HashMap<String, Arc<Prepared>>> {
        static STORE: OnceLock<Mutex<HashMap<String, Arc<Prepared>>>> = OnceLock::new();
        STORE
            .get_or_init(Default::default)
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

fn read_wav(bytes: &[u8]) -> Result<(u32, usize, Vec<f32>, bool), String> {
    let patched = whole_frames(bytes);
    let bytes = patched.as_deref().unwrap_or(bytes);
    let reader = hound::WavReader::new(std::io::Cursor::new(bytes))
        .map_err(|error| format!("not a WAV impulse response: {error}"))?;
    let spec = reader.spec();

    if !(8_000..=384_000).contains(&spec.sample_rate) {
        return Err(format!(
            "unsupported IR sample rate {} Hz",
            spec.sample_rate
        ));
    }

    if !(1..=2).contains(&spec.channels) {
        return Err("an impulse response must be mono or stereo".into());
    }

    let channels = usize::from(spec.channels);
    let frames = (f64::from(spec.sample_rate) * MAX_SOURCE_SECONDS).ceil() as usize;
    let cut = reader.duration() as usize > frames;
    let count = frames * channels;
    let samples: Result<Vec<f32>, hound::Error> = match (spec.sample_format, spec.bits_per_sample) {
        (hound::SampleFormat::Float, 32) => {
            let mut reader = reader;
            reader.samples::<f32>().take(count).collect()
        }
        (hound::SampleFormat::Int, bits @ 8..=32) => {
            let scale = 1.0 / (1u64 << (bits - 1)) as f32;
            let mut reader = reader;
            reader
                .samples::<i32>()
                .take(count)
                .map(|sample| sample.map(|sample| sample as f32 * scale))
                .collect()
        }
        _ => return Err("unsupported IR sample format".into()),
    };

    Ok((
        spec.sample_rate,
        channels,
        samples.map_err(|error| format!("unreadable impulse response: {error}"))?,
        cut,
    ))
}

// Many cabinet IRs in the wild end their data chunk inside a frame (a stray byte strict readers refuse).
fn whole_frames(bytes: &[u8]) -> Option<Vec<u8>> {
    let word = |at: usize| {
        bytes
            .get(at..at + 4)
            .map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]))
    };

    if bytes.get(0..4) != Some(b"RIFF") || bytes.get(8..12) != Some(b"WAVE") {
        return None;
    }

    let mut at = 12;
    let mut block_align = 0u32;

    while let (Some(id), Some(size)) = (bytes.get(at..at + 4), word(at + 4)) {
        match id {
            b"fmt " => {
                block_align = bytes
                    .get(at + 20..at + 22)
                    .map_or(0, |b| u32::from(u16::from_le_bytes([b[0], b[1]])));
            }
            b"data" if block_align > 0 && size % block_align != 0 => {
                let mut fixed = bytes.to_vec();

                fixed[at + 4..at + 8].copy_from_slice(&(size - size % block_align).to_le_bytes());

                return Some(fixed);
            }
            b"data" => return None,
            _ => {}
        }

        at = at.checked_add(8 + size as usize + (size as usize & 1))?;
    }

    None
}

fn prepare(bytes: &[u8], trim: bool) -> Result<Prepared, String> {
    if bytes.len() > MAX_IR_BYTES {
        return Err(format!(
            "cabinet IRs are limited to {} MiB",
            MAX_IR_BYTES >> 20
        ));
    }

    let (rate, channels, mut samples, cut) = read_wav(bytes)?;

    if samples.iter().any(|value| !value.is_finite()) {
        return Err("the impulse response holds invalid samples".into());
    }

    if rate != INTERNAL_SAMPLE_RATE {
        samples = resample(&samples, channels, rate, INTERNAL_SAMPLE_RATE)?;
    }

    let mut taps: Vec<Vec<f32>> = (0..channels)
        .map(|channel| {
            samples
                .iter()
                .skip(channel)
                .step_by(channels)
                .copied()
                .collect()
        })
        .collect();
    let peak = taps
        .iter()
        .flatten()
        .fold(0.0f32, |peak, value| peak.max(value.abs()));

    if peak < SILENT {
        return Err(if cut {
            format!("the impulse response is silent in its first {MAX_SOURCE_SECONDS} s")
        } else {
            "the impulse response is silent".into()
        });
    }

    let threshold = peak * 1.0e-3;
    let first = if trim {
        taps.iter()
            .filter_map(|channel| channel.iter().position(|value| value.abs() >= threshold))
            .min()
            .unwrap_or(0)
            .saturating_sub(PRE_ROLL)
    } else {
        0
    };
    let truncated = cut || taps[0].len() - first > MAX_IR_TAPS;

    for channel in &mut taps {
        channel.drain(..first);
        channel.truncate(MAX_IR_TAPS);

        if truncated && channel.len() >= FADE_TAPS {
            let length = channel.len();

            for (index, value) in channel[length - FADE_TAPS..].iter_mut().enumerate() {
                *value *= 1.0 - (index + 1) as f32 / FADE_TAPS as f32;
            }
        }
    }

    let energy = taps
        .iter()
        .map(|channel| {
            channel
                .iter()
                .map(|&value| f64::from(value) * f64::from(value))
                .sum::<f64>()
        })
        .sum::<f64>()
        / channels as f64;

    if energy < f64::from(SILENT * SILENT) {
        return Err("the impulse response is silent".into());
    }

    let scale = (1.0 / energy.sqrt()) as f32;
    let length = taps[0].len();
    let impulses = taps
        .iter()
        .map(|channel| {
            Impulse::new(
                &channel
                    .iter()
                    .map(|value| value * scale)
                    .collect::<Vec<f32>>(),
            )
        })
        .collect::<Result<Vec<_>, _>>()?;

    Ok(Prepared {
        impulses,
        info: CabInfo {
            channels: channels as u8,
            length_ms: length as f32 * 1_000.0 / INTERNAL_SAMPLE_RATE as f32,
            truncated,
        },
    })
}

pub fn inspect(bytes: &[u8], trim: bool) -> Result<CabInfo, String> {
    prepare(bytes, trim).map(|prepared| prepared.info)
}

pub(crate) struct CabEffect {
    convolvers: Vec<Convolver>,
    mono: bool,
    low: [Biquad; 2],
    high: [Biquad; 2],
    gain: f32,
    mix: f32,
    scratch_in: Vec<f32>,
    scratch_out: [Vec<f32>; 2],
}

impl CabEffect {
    pub(crate) fn new(params: &CabParams, sample_rate: f32) -> Result<Self, String> {
        for (name, value, range) in [
            ("gainDb", params.gain_db, -36.0..=36.0),
            ("lowCutHz", params.low_cut_hz, 10.0..=1_000.0),
            ("highCutHz", params.high_cut_hz, 1_000.0..=22_000.0),
            ("mix", params.mix, 0.0..=1.0),
        ] {
            if !value.is_finite() || !range.contains(&value) {
                return Err(format!(
                    "cab.{name} must be within {}..{}",
                    range.start(),
                    range.end()
                ));
            }
        }

        let prepared = CabLibrary::get(&params.path)?;
        let mono = !params.stereo && prepared.impulses.len() == 1;
        let last = prepared.impulses.len() - 1;
        let convolvers = if mono {
            vec![Convolver::new(prepared.impulses[0].clone())]
        } else {
            (0..2)
                .map(|channel| Convolver::new(prepared.impulses[channel.min(last)].clone()))
                .collect()
        };
        let high_cut = params.high_cut_hz.min(0.45 * sample_rate);

        Ok(Self {
            convolvers,
            mono,
            low: [
                Biquad::highpass(sample_rate, params.low_cut_hz, 0.707),
                Biquad::highpass(sample_rate, params.low_cut_hz, 0.707),
            ],
            high: [
                Biquad::lowpass(sample_rate, high_cut, 0.707),
                Biquad::lowpass(sample_rate, high_cut, 0.707),
            ],
            gain: gain_from_db(params.gain_db),
            mix: params.mix,
            scratch_in: vec![0.0; BLOCK],
            scratch_out: [vec![0.0; BLOCK], vec![0.0; BLOCK]],
        })
    }

    fn render_block(&mut self, input: &[f32], output: &mut [f32], frames: usize) {
        if self.mono {
            for (frame, value) in self.scratch_in[..frames].iter_mut().enumerate() {
                *value = 0.5 * (input[2 * frame] + input[2 * frame + 1]);
            }

            self.convolvers[0].process(
                &self.scratch_in[..frames],
                &mut self.scratch_out[0][..frames],
            );
            let (left, right) = self.scratch_out.split_at_mut(1);
            right[0][..frames].copy_from_slice(&left[0][..frames]);
        } else {
            for (channel, convolver) in self.convolvers.iter_mut().enumerate() {
                for (frame, value) in self.scratch_in[..frames].iter_mut().enumerate() {
                    *value = input[2 * frame + channel];
                }

                convolver.process(
                    &self.scratch_in[..frames],
                    &mut self.scratch_out[channel][..frames],
                );
            }
        }

        for channel in 0..2 {
            for frame in 0..frames {
                let wet = self.high[channel]
                    .next(self.low[channel].next(self.scratch_out[channel][frame]))
                    * self.gain;
                output[2 * frame + channel] =
                    self.mix * wet + (1.0 - self.mix) * input[2 * frame + channel];
            }
        }
    }
}

impl Effect for CabEffect {
    fn render(&mut self, input: &[f32], output: &mut [f32], frames: usize, _sample_rate: f32) {
        let mut start = 0;

        while start < frames {
            let n = (frames - start).min(BLOCK);
            self.render_block(
                &input[2 * start..2 * (start + n)],
                &mut output[2 * start..2 * (start + n)],
                n,
            );
            start += n;
        }
    }

    fn reset(&mut self) {
        self.convolvers.iter_mut().for_each(Convolver::reset);
        self.low
            .iter_mut()
            .chain(self.high.iter_mut())
            .for_each(Biquad::reset);
    }
}

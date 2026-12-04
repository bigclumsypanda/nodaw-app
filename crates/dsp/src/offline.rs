use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;

use rubato::audioadapter_buffers::owned::InterleavedOwned;
use rubato::{Fft, FixedSync, Resampler};

use crate::engine::{Engine, EngineError, OutputMode};
pub use crate::offline_cancel::{cancel_requested, cancel_scope, CancelScope};
use crate::offline_progress::{report_frames, report_start};
use crate::plan::{RenderPlan, INTERNAL_SAMPLE_RATE};
use crate::traits::EngineFactories;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum SampleFormat {
    F32,
    I24,
    I16,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct OfflineRenderOptions {
    pub block_frames: usize,
    pub max_tail_seconds: f32,
}

impl OfflineRenderOptions {
    // sfizz output depends on the block size, so it is pinned.
    pub const SONG_EXPORT: Self = Self {
        block_frames: 4096,
        max_tail_seconds: 30.0,
    };
}

impl Default for OfflineRenderOptions {
    fn default() -> Self {
        Self {
            block_frames: 512,
            max_tail_seconds: 5.0,
        }
    }
}

#[derive(Debug)]
pub enum OfflineError {
    Engine(EngineError),
    Cancelled,
    Stale,
    Io(String),
    Resample(String),
    Failed(String),
}

impl From<EngineError> for OfflineError {
    fn from(error: EngineError) -> Self {
        Self::Engine(error)
    }
}

impl std::fmt::Display for OfflineError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Engine(error) => write!(formatter, "{error}"),
            Self::Cancelled => write!(formatter, "render canceled"),
            Self::Stale => write!(formatter, "the project changed during the render"),
            Self::Io(message) => write!(formatter, "wav io: {message}"),
            Self::Failed(message) => write!(formatter, "render failed: {message}"),
            Self::Resample(message) => write!(formatter, "resampling failed: {message}"),
        }
    }
}

impl std::error::Error for OfflineError {}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct RenderSummary {
    pub frames: u64,
    pub peak: f32,
}

pub fn check_engine(engine: &Engine) -> Result<(), OfflineError> {
    match engine.failure() {
        Some(failure) => Err(OfflineError::Failed(failure.to_string())),
        None => Ok(()),
    }
}

pub struct OfflineRenderer {
    engine: Engine,
    options: OfflineRenderOptions,
}

impl OfflineRenderer {
    pub fn new(plan: &RenderPlan, options: OfflineRenderOptions) -> Result<Self, EngineError> {
        Self::with_factories(plan, options, EngineFactories::default())
    }

    pub fn with_factories(
        plan: &RenderPlan,
        options: OfflineRenderOptions,
        factories: EngineFactories,
    ) -> Result<Self, EngineError> {
        let mut engine = Engine::with_factories(plan, OutputMode::Export, factories)?;

        engine.render_tracks_in_parallel();

        Ok(Self { engine, options })
    }

    pub fn render_to_sink(
        &mut self,
        cancel: &AtomicBool,
        sink: &mut dyn FnMut(&[f32]) -> Result<(), OfflineError>,
    ) -> Result<RenderSummary, OfflineError> {
        let latency = self.engine.latency_frames() as u64;
        let total = self.engine.duration_frames() + latency;
        let block = self.options.block_frames.clamp(64, 8_192);
        let mut buffer = vec![0.0f32; block * 2];
        let silence = crate::tail::TAIL_AUDIBLE;
        let silence_hold = crate::tail::TAIL_HOLD_FRAMES;
        let max_tail =
            (self.options.max_tail_seconds.max(0.0) * INTERNAL_SAMPLE_RATE as f32) as u64;
        let mut tail_frames = 0u64;
        let mut last_loud = 0u64;
        let mut trim = latency;
        let mut frames_written = 0u64;
        let mut peak = 0.0f32;
        let _scope = cancel_scope(cancel);

        report_start(total);
        check_engine(&self.engine)?;

        loop {
            if cancel.load(Ordering::Relaxed) {
                return Err(OfflineError::Cancelled);
            }

            let processed = self.engine.frame();
            let remaining = total.saturating_sub(processed);
            let frames = if remaining > 0 {
                remaining.min(block as u64) as usize
            } else {
                block
            };
            let slice = &mut buffer[..frames * 2];
            self.engine.process(slice);
            check_engine(&self.engine)?;
            report_frames(processed + frames as u64);
            let mut stop = false;

            if processed >= total {
                if let Some(index) = last_index_above(slice, silence) {
                    last_loud = processed + (index / 2) as u64;
                }

                tail_frames += frames as u64;
                stop = processed >= last_loud + silence_hold || tail_frames >= max_tail;
            }

            let drop_frames = trim.min(frames as u64) as usize;
            trim -= drop_frames as u64;
            let audible = &slice[drop_frames * 2..];

            for sample in audible {
                peak = peak.max(sample.abs());
            }

            sink(audible)?;
            frames_written += (audible.len() / 2) as u64;

            if stop {
                break;
            }
        }

        Ok(RenderSummary {
            frames: frames_written,
            peak,
        })
    }

    pub fn render(
        &mut self,
        cancel: &AtomicBool,
        on_block: &mut dyn FnMut(u64, &[f32]),
    ) -> Result<Vec<f32>, OfflineError> {
        let latency = self.engine.latency_frames() as u64;
        let total = self.engine.duration_frames() + latency;
        let block = self.options.block_frames.clamp(64, 8_192);
        let mut buffer = vec![0.0f32; block * 2];
        let mut output: Vec<f32> = Vec::new();
        let silence = crate::tail::TAIL_AUDIBLE;
        let silence_hold = crate::tail::TAIL_HOLD_FRAMES;
        let max_tail =
            (self.options.max_tail_seconds.max(0.0) * INTERNAL_SAMPLE_RATE as f32) as u64;
        let mut tail_frames = 0u64;
        let mut last_loud = 0u64;
        let _scope = cancel_scope(cancel);

        report_start(total);
        check_engine(&self.engine)?;

        loop {
            if cancel.load(Ordering::Relaxed) {
                return Err(OfflineError::Cancelled);
            }

            let processed = self.engine.frame();
            let remaining = total.saturating_sub(processed);
            let frames = if remaining > 0 {
                remaining.min(block as u64) as usize
            } else {
                block
            };
            let slice = &mut buffer[..frames * 2];
            self.engine.process(slice);
            check_engine(&self.engine)?;
            report_frames(processed + frames as u64);
            on_block(processed, slice);
            output.extend_from_slice(slice);

            if processed < total {
                continue;
            }

            if let Some(index) = last_index_above(slice, silence) {
                last_loud = processed + (index / 2) as u64;
            }

            tail_frames += frames as u64;

            if processed >= last_loud + silence_hold || tail_frames >= max_tail {
                break;
            }
        }

        let rendered = (output.len() / 2) as u64;
        let end = total.max((last_loud + silence_hold).min(total + max_tail));
        let end = end.min(rendered) as usize;
        output.truncate(end * 2);
        let trim = (latency as usize * 2).min(output.len());
        output.drain(..trim);

        Ok(output)
    }

    pub fn engine(&self) -> &Engine {
        &self.engine
    }
}

fn last_index_above(slice: &[f32], threshold: f32) -> Option<usize> {
    slice.iter().rposition(|sample| sample.abs() >= threshold)
}

pub struct OfflineRenderJob {
    cancel: Arc<AtomicBool>,
    frames_done: Arc<AtomicU64>,
    handle: std::thread::JoinHandle<Result<RenderSummary, OfflineError>>,
}

impl OfflineRenderJob {
    #[allow(clippy::too_many_arguments)]
    pub fn spawn_to_wav(
        path: PathBuf,
        plan: RenderPlan,
        options: OfflineRenderOptions,
        format: SampleFormat,
        output_sample_rate: u32,
        revision: u64,
        current_revision: Arc<AtomicU64>,
    ) -> Result<Self, OfflineError> {
        let cancel = Arc::new(AtomicBool::new(false));
        let frames_done = Arc::new(AtomicU64::new(0));
        let cancel_thread = Arc::clone(&cancel);
        let frames_thread = Arc::clone(&frames_done);
        let stale = Arc::new(AtomicBool::new(false));
        let stale_thread = Arc::clone(&stale);
        let handle = std::thread::Builder::new()
            .name("nodaw-offline-render".into())
            .spawn(move || {
                let mut renderer = OfflineRenderer::new(&plan, options)?;
                let mut sink = WavSink::create(&path, format, output_sample_rate)?;
                let mut processed_before = 0u64;
                let summary = renderer.render_to_sink(&cancel_thread, &mut |block| {
                    processed_before += (block.len() / 2) as u64;
                    frames_thread.store(processed_before, Ordering::Relaxed);

                    if current_revision.load(Ordering::Relaxed) != revision {
                        stale_thread.store(true, Ordering::Relaxed);
                        cancel_thread.store(true, Ordering::Relaxed);

                        return Err(OfflineError::Cancelled);
                    }

                    sink.write(block)
                });

                let summary = match summary {
                    Err(OfflineError::Cancelled) if stale.load(Ordering::Relaxed) => {
                        return Err(OfflineError::Stale);
                    }
                    other => other?,
                };
                sink.finish()?;

                Ok(summary)
            })
            .map_err(|error| OfflineError::Io(error.to_string()))?;

        Ok(Self {
            cancel,
            frames_done,
            handle,
        })
    }

    pub fn cancel(&self) {
        self.cancel.store(true, Ordering::Relaxed);
    }

    pub fn frames_done(&self) -> u64 {
        self.frames_done.load(Ordering::Relaxed)
    }

    pub fn join(self) -> Result<RenderSummary, OfflineError> {
        self.handle
            .join()
            .map_err(|_| OfflineError::Io("the render thread panicked".into()))?
    }
}

pub struct WavSink {
    writer: Option<hound::WavWriter<std::io::BufWriter<std::fs::File>>>,
    format: SampleFormat,
    dither: Dither,
    resampler: Option<StreamingResampler>,
}

impl WavSink {
    pub fn create(
        path: &Path,
        format: SampleFormat,
        output_sample_rate: u32,
    ) -> Result<Self, OfflineError> {
        let spec = hound::WavSpec {
            channels: 2,
            sample_rate: output_sample_rate,
            bits_per_sample: match format {
                SampleFormat::F32 => 32,
                SampleFormat::I24 => 24,
                SampleFormat::I16 => 16,
            },
            sample_format: match format {
                SampleFormat::F32 => hound::SampleFormat::Float,
                SampleFormat::I24 | SampleFormat::I16 => hound::SampleFormat::Int,
            },
        };
        let writer = hound::WavWriter::create(path, spec)
            .map_err(|error| OfflineError::Io(error.to_string()))?;
        let resampler = if output_sample_rate == INTERNAL_SAMPLE_RATE {
            None
        } else {
            Some(StreamingResampler::new(
                INTERNAL_SAMPLE_RATE,
                output_sample_rate,
            )?)
        };

        Ok(Self {
            writer: Some(writer),
            format,
            dither: Dither::new(),
            resampler,
        })
    }

    pub fn write(&mut self, interleaved: &[f32]) -> Result<(), OfflineError> {
        if self.resampler.is_some() {
            let mut converted = Vec::new();
            let resampler = self.resampler.as_mut().expect("checked above");
            resampler.push(interleaved, &mut |block| {
                converted.extend_from_slice(block);

                Ok(())
            })?;

            return self.write_samples(&converted);
        }

        self.write_samples(interleaved)
    }

    pub fn finish(&mut self) -> Result<(), OfflineError> {
        if let Some(resampler) = self.resampler.as_mut() {
            let mut converted = Vec::new();
            resampler.finish(&mut |block| {
                converted.extend_from_slice(block);

                Ok(())
            })?;
            self.write_samples(&converted)?;
        }

        if let Some(writer) = self.writer.take() {
            writer
                .finalize()
                .map_err(|error| OfflineError::Io(error.to_string()))?;
        }

        Ok(())
    }

    fn write_samples(&mut self, samples: &[f32]) -> Result<(), OfflineError> {
        let Some(writer) = self.writer.as_mut() else {
            return Err(OfflineError::Io("wav sink already finished".into()));
        };

        match self.format {
            SampleFormat::F32 => {
                for &sample in samples {
                    writer
                        .write_sample(sample)
                        .map_err(|error| OfflineError::Io(error.to_string()))?;
                }
            }
            SampleFormat::I24 => {
                for &sample in samples {
                    let value = quantize(sample, 8_388_607.0, self.dither.next());
                    writer
                        .write_sample(value)
                        .map_err(|error| OfflineError::Io(error.to_string()))?;
                }
            }
            SampleFormat::I16 => {
                for &sample in samples {
                    let value = quantize(sample, 32_767.0, self.dither.next());
                    writer
                        .write_sample(value)
                        .map_err(|error| OfflineError::Io(error.to_string()))?;
                }
            }
        }

        Ok(())
    }
}

struct StreamingResampler {
    resampler: Fft<f64>,
    pending: Vec<f64>,
    input_frames: usize,
    produced_frames: usize,
    delay_remaining: usize,
    output_chunk: usize,
}

impl StreamingResampler {
    fn new(input_rate: u32, output_rate: u32) -> Result<Self, OfflineError> {
        let resampler = Fft::<f64>::new(
            input_rate as usize,
            output_rate as usize,
            1024,
            2,
            FixedSync::Both,
        )
        .map_err(|error| OfflineError::Resample(error.to_string()))?;
        let delay = resampler.output_delay();

        Ok(Self {
            resampler,
            pending: Vec::new(),
            input_frames: 0,
            produced_frames: 0,
            delay_remaining: delay,
            output_chunk: 0,
        })
    }

    fn push(
        &mut self,
        input: &[f32],
        emit: &mut dyn FnMut(&[f32]) -> Result<(), OfflineError>,
    ) -> Result<(), OfflineError> {
        self.pending
            .extend(input.iter().map(|sample| *sample as f64));
        self.input_frames += input.len() / 2;

        self.drain(emit)
    }

    fn finish(
        &mut self,
        emit: &mut dyn FnMut(&[f32]) -> Result<(), OfflineError>,
    ) -> Result<(), OfflineError> {
        let expected = (self.input_frames as f64 * self.resampler.output_frames_next() as f64
            / self.resampler.input_frames_next() as f64)
            .round() as usize;

        while self.produced_frames < expected {
            let needed = self.resampler.input_frames_next();
            self.pending.extend(std::iter::repeat_n(0.0f64, needed * 2));
            self.drain(emit)?;

            if self.pending.is_empty() && self.produced_frames < expected {
                break;
            }
        }

        Ok(())
    }

    fn drain(
        &mut self,
        emit: &mut dyn FnMut(&[f32]) -> Result<(), OfflineError>,
    ) -> Result<(), OfflineError> {
        loop {
            let needed = self.resampler.input_frames_next();

            if self.pending.len() < needed * 2 {
                break;
            }

            let chunk: Vec<f64> = self.pending.drain(..needed * 2).collect();
            let input = InterleavedOwned::new_from(chunk, 2, needed)
                .map_err(|error| OfflineError::Resample(error.to_string()))?;

            if self.output_chunk == 0 {
                self.output_chunk = self.resampler.output_frames_next();
            }

            let mut output = InterleavedOwned::<f64>::new(0.0, 2, self.output_chunk);
            let (_, produced) = self
                .resampler
                .process_into_buffer(&input, &mut output, None)
                .map_err(|error| OfflineError::Resample(error.to_string()))?;
            let mut data = output.take_data();
            data.truncate(produced * 2);

            let mut frames: Vec<f32> = data.into_iter().map(|sample| sample as f32).collect();

            if self.delay_remaining > 0 {
                let drop_samples = (self.delay_remaining * 2).min(frames.len());
                frames.drain(..drop_samples);
                self.delay_remaining -= drop_samples / 2;
            }

            self.produced_frames += frames.len() / 2;

            if !frames.is_empty() {
                emit(&frames)?;
            }
        }

        Ok(())
    }
}

struct Dither {
    state: u32,
}

impl Dither {
    fn new() -> Self {
        Self { state: 0x9e37_79b9 }
    }

    #[inline]
    fn next(&mut self) -> f32 {
        let first = self.uniform() - 0.5;
        let second = self.uniform() - 0.5;

        first - second
    }

    #[inline]
    fn uniform(&mut self) -> f32 {
        let mut state = self.state;
        state ^= state << 13;
        state ^= state >> 17;
        state ^= state << 5;
        self.state = state;

        state as f32 / u32::MAX as f32
    }
}

#[inline]
fn quantize(sample: f32, scale: f32, dither: f32) -> i32 {
    let value = (sample.clamp(-1.0, 1.0) * (scale + 0.5)) + dither;

    value.round().clamp(-scale - 1.0, scale) as i32
}

pub fn write_wav(
    path: &Path,
    samples: &[f32],
    format: SampleFormat,
    output_sample_rate: u32,
) -> Result<(), OfflineError> {
    let converted;

    let samples = if output_sample_rate == INTERNAL_SAMPLE_RATE {
        samples
    } else {
        converted = resample_all(samples, INTERNAL_SAMPLE_RATE, output_sample_rate)?;

        &converted
    };
    let mut sink = WavSink::create(path, format, INTERNAL_SAMPLE_RATE)?;
    sink.write(samples)?;
    sink.finish()?;

    Ok(())
}

fn resample_all(samples: &[f32], from: u32, to: u32) -> Result<Vec<f32>, OfflineError> {
    let frames = samples.len() / 2;

    if frames == 0 {
        return Ok(Vec::new());
    }

    let input: Vec<f64> = samples.iter().map(|&sample| sample as f64).collect();
    let adapter = InterleavedOwned::new_from(input, 2, frames)
        .map_err(|error| OfflineError::Resample(error.to_string()))?;
    let mut resampler = Fft::<f64>::new(from as usize, to as usize, 1024, 2, FixedSync::Both)
        .map_err(|error| OfflineError::Resample(error.to_string()))?;
    let output = resampler
        .process_all(&adapter, frames, None)
        .map_err(|error| OfflineError::Resample(error.to_string()))?;
    let data = output.take_data();

    Ok(data.into_iter().map(|sample| sample as f32).collect())
}

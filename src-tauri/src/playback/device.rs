use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::FromSample;
use cpal::{BufferSize, SampleFormat, SizedSample, StreamConfig, SupportedBufferSize};

use nodaw_dsp::engine::{ChaseEvent, Consumer, Engine, Producer, Reclaimed};
use nodaw_dsp::tail::TailWatch;
use rubato::audioadapter::Adapter as _;
use rubato::audioadapter::AdapterMut as _;
use rubato::audioadapter_buffers::owned::InterleavedOwned;
use rubato::{Fft, FixedSync, Resampler};

use super::control::EngineUpdate;
use super::default_output;
use super::telemetry::Telemetry;

const MAX_DEVICE_FRAMES: usize = 8_192;
const ENGINE_SAMPLE_RATE: u32 = 48_000;
const PREVIEW_TAIL_FRAMES: u64 = 4 * ENGINE_SAMPLE_RATE as u64;

const END_TAIL_MAX_FRAMES: u64 = ENGINE_SAMPLE_RATE as u64 * 8;
const RECLAIM_OVERFLOW: usize = 8;

pub struct DeviceStreams {
    pub _stream: cpal::Stream,
    pub failed: Arc<AtomicBool>,
    pub sample_rate: u32,
    pub buffer_frames: u32,
    pub channel: String,
    pub followed_default: Option<String>,
}

pub(crate) struct CallbackState {
    pub engine: Engine,
    updates: Consumer<EngineUpdate>,
    reclaimed: Producer<Reclaimed>,
    overflow: Vec<Reclaimed>,
    telemetry: Arc<Telemetry>,
    playing: bool,
    loop_range: Option<(u64, u64)>,
    loop_chase: Vec<ChaseEvent>,
    resampler: Option<BoundaryResampler>,
    engine_buffer: Vec<f32>,
    convert_buffer: Vec<f32>,
    callback_budget_micros: u64,
    device_rate: u32,
    reclaim_signal: Arc<(std::sync::Mutex<()>, std::sync::Condvar)>,
    preview_frames: u64,
    thread_reported: bool,
    tail: TailWatch,
}

fn render_segment(
    engine: &mut Engine,
    loop_range: Option<(u64, u64)>,
    loop_chase: &[ChaseEvent],
    out: &mut [f32],
) {
    let frames = out.len() / 2;

    if frames == 0 {
        return;
    }

    let mut offset = 0usize;

    while offset < frames {
        let Some((start, end)) = loop_range else {
            engine.process(&mut out[offset * 2..]);
            offset = frames;
            continue;
        };

        if engine.frame() >= end {
            engine.wrap(start);
            engine.chase(loop_chase);
        }

        let remaining = end.saturating_sub(engine.frame()).max(1) as usize;
        let chunk = remaining.min(frames - offset);

        engine.process(&mut out[offset * 2..(offset + chunk) * 2]);
        offset += chunk;
    }
}

fn render_into(
    engine: &mut Engine,
    loop_range: Option<(u64, u64)>,
    loop_chase: &[ChaseEvent],
    out: &mut [f32],
    held: bool,
) {
    if held {
        engine.process_held(out);
    } else {
        render_segment(engine, loop_range, loop_chase, out);
    }
}

impl CallbackState {
    fn render(&mut self, data: &mut [f32]) {
        let started = Instant::now();

        crate::plugin_host::note_callback_frames(self.engine_frames(data.len() / 2));
        self.drain_updates();
        self.engine
            .set_spectrum_tap(self.telemetry.spectrum.target());

        if self.playing {
            self.render_engine(data, false);
            self.stop_at_song_end(data);
        } else if self.preview_frames > 0 || crate::plugin_host::editor_open() {
            self.render_engine(data, true);
            self.preview_frames = self.preview_frames.saturating_sub((data.len() / 2) as u64);
        } else {
            data.fill(0.0);
            self.engine.finish_fade();
        }

        self.retire_graph();

        let micros = started.elapsed().as_micros() as u64;

        if micros > self.callback_budget_micros {
            self.telemetry.count_xrun();
        }

        if !self.thread_reported {
            self.telemetry
                .report_audio_thread(crate::realtime::current_thread_id());
            self.thread_reported = true;
        }

        self.telemetry
            .record_load(micros, self.callback_budget_micros);
        self.telemetry.store_track_load(self.engine.track_costs());
        self.telemetry
            .store_gain_reduction(self.engine.take_gain_reduction());
        self.telemetry.spectrum.store(self.engine.spectrum_tap());

        let (meters, energy) = (self.engine.meters(), self.engine.meter_energy());
        let meter_frames = self.engine.meter_frames();

        self.telemetry.set_playing(self.playing);
        self.telemetry
            .store(self.engine.frame(), meters, energy, meter_frames, micros);

        if self.engine.needs_compaction() {
            self.telemetry.set_needs_compaction(true);
        }

        self.engine.reset_meters();
    }

    fn render_engine(&mut self, data: &mut [f32], held: bool) {
        let needed = self.engine_frames(data.len() / 2);
        let Some(resampler) = self.resampler.as_mut() else {
            render_into(
                &mut self.engine,
                self.loop_range,
                &self.loop_chase,
                data,
                held,
            );

            return;
        };

        render_into(
            &mut self.engine,
            self.loop_range,
            &self.loop_chase,
            &mut self.engine_buffer[..needed * 2],
            held,
        );
        resampler.push(&self.engine_buffer[..needed * 2]);
        resampler.pull(data);
    }

    fn engine_frames(&self, out_frames: usize) -> usize {
        if self.resampler.is_none() {
            return out_frames;
        }

        ((out_frames as f64 * ENGINE_SAMPLE_RATE as f64 / self.device_rate as f64).ceil() as usize
            + 8)
        .min(self.engine_buffer.len() / 2)
    }

    fn stop_at_song_end(&mut self, played: &[f32]) {
        let last_bar = self.engine.duration_frames();
        let frame = self.engine.frame();

        if self.loop_range.is_some() || frame < last_bar {
            self.tail.reset();

            return;
        }

        let tail_ended = self.tail.ended(played, self.device_rate);

        if !tail_ended && frame < last_bar.saturating_add(END_TAIL_MAX_FRAMES) {
            return;
        }

        self.tail.reset();
        self.playing = false;
        self.engine.seek(0);
        self.telemetry.mark_reached_end();
    }

    fn drain_updates(&mut self) {
        while let Some(update) = self.updates.try_pop() {
            match update {
                EngineUpdate::Diff(diff) => {
                    let reclaimed = self.engine.apply_prepared(diff);

                    self.park(reclaimed);
                }
                EngineUpdate::Swap(plan, at_frame, chase) => {
                    let reclaimed = self.engine.swap(plan, at_frame);

                    self.park(reclaimed);
                    self.engine.chase(&chase);
                    self.park(Reclaimed::Chase(chase));
                }
                EngineUpdate::Seek { frame, chase } => {
                    self.engine.seek(frame);
                    self.engine.chase(&chase);
                    self.park(Reclaimed::Chase(chase));
                }
                EngineUpdate::SetPlaying(playing) => self.playing = playing,
                EngineUpdate::Preview(note) => {
                    self.engine.preview_note(note);
                    self.preview_frames = PREVIEW_TAIL_FRAMES;
                }
                EngineUpdate::SetLoop { range, chase } => {
                    let previous = std::mem::replace(&mut self.loop_chase, chase);

                    self.loop_range = range;
                    self.park(Reclaimed::Chase(previous));
                }
            }
        }
    }

    fn retire_graph(&mut self) {
        if let Some(retired) = self.engine.take_retired() {
            self.park(retired);
        }

        if let Some(faded) = self.engine.take_faded_effect() {
            self.park(faded);
        }
    }

    fn park(&mut self, reclaimed: Reclaimed) {
        if matches!(reclaimed, Reclaimed::Nothing) {
            return;
        }

        match self.reclaimed.try_push(reclaimed) {
            Ok(()) => {
                self.reclaim_signal.1.notify_one();
            }
            Err(returned) => {
                if self.overflow.len() < self.overflow.capacity() {
                    self.overflow.push(returned);
                } else {
                    self.telemetry.count_leaked_reclaim();
                    std::mem::forget(returned);
                }
            }
        }
    }
}

// Used once here: macOS boxes std's pthread condvar lazily, so a first notify_one would allocate on the audio thread.
pub(crate) fn reclaim_signal() -> Arc<(std::sync::Mutex<()>, std::sync::Condvar)> {
    let signal = Arc::new((std::sync::Mutex::new(()), std::sync::Condvar::new()));

    drop(signal.0.lock());
    signal.1.notify_one();
    signal
}

#[allow(clippy::too_many_arguments)]
pub fn build(
    engine: Engine,
    updates: Consumer<EngineUpdate>,
    reclaimed: Producer<Reclaimed>,
    telemetry: Arc<Telemetry>,
    buffer_frames: u32,
    playing: bool,
    loop_range: Option<(u64, u64)>,
    loop_chase: Vec<ChaseEvent>,
    device_id: Option<&str>,
    reclaim_signal: Arc<(std::sync::Mutex<()>, std::sync::Condvar)>,
) -> Result<DeviceStreams, String> {
    let host = cpal::default_host();
    let chosen = device_id.and_then(|wanted| {
        host.output_devices().ok().and_then(|mut devices| {
            devices.find(|device| {
                device
                    .id()
                    .map(|id| id.to_string() == wanted)
                    .unwrap_or(false)
            })
        })
    });
    let (device, followed_default) = match chosen {
        Some(device) => (device, None),
        None => default_output::open(&host).ok_or_else(|| match device_id {
            Some(wanted) => format!("audio device `{wanted}` is gone"),
            None => "no default output device".to_string(),
        })?,
    };
    let (config, sample_format) = pick_config(&device, buffer_frames)?;
    let device_rate = config.sample_rate;
    let resampler = if device_rate == ENGINE_SAMPLE_RATE {
        None
    } else {
        Some(BoundaryResampler::new(ENGINE_SAMPLE_RATE, device_rate)?)
    };
    let actual_buffer = match config.buffer_size {
        BufferSize::Fixed(frames) => frames,
        BufferSize::Default => buffer_frames,
    };
    let callback_budget_micros = (actual_buffer as f64 / device_rate as f64 * 1_000_000.0) as u64;
    let failed = Arc::new(AtomicBool::new(false));
    let failed_error = Arc::clone(&failed);
    let error_telemetry = Arc::clone(&telemetry);
    let promote_telemetry = Arc::clone(&telemetry);
    let channel = device
        .description()
        .map(|description| description.name().to_string())
        .unwrap_or_else(|_| format!("{} output", host.id().name()));
    telemetry.reset_audio_thread();

    let state = CallbackState {
        engine,
        updates,
        reclaimed,
        overflow: Vec::with_capacity(RECLAIM_OVERFLOW),
        telemetry,
        playing,
        loop_range,
        loop_chase,
        resampler,
        engine_buffer: vec![0.0f32; MAX_DEVICE_FRAMES * 4 * 2],
        convert_buffer: vec![0.0f32; MAX_DEVICE_FRAMES * 4 * 2],
        callback_budget_micros,
        device_rate,
        reclaim_signal,
        preview_frames: 0,
        tail: TailWatch::new(),
        thread_reported: false,
    };
    let stream = match sample_format {
        SampleFormat::F32 => {
            build_stream::<f32>(&device, config, state, failed_error, error_telemetry)
        }
        SampleFormat::I16 => {
            build_stream::<i16>(&device, config, state, failed_error, error_telemetry)
        }
        SampleFormat::I32 => {
            build_stream::<i32>(&device, config, state, failed_error, error_telemetry)
        }
        other => Err(format!(
            "device sample format {other:?} is not supported (F32/I16/I32)"
        )),
    }?;
    stream
        .play()
        .map_err(|error| format!("cannot start output stream: {error}"))?;
    promote_when_running(promote_telemetry);

    Ok(DeviceStreams {
        _stream: stream,
        failed,
        sample_rate: device_rate,
        buffer_frames: actual_buffer,
        channel,
        followed_default,
    })
}

fn promote_when_running(telemetry: Arc<Telemetry>) {
    if std::env::var("NODAW_REALTIME").is_ok_and(|value| value == "off") {
        telemetry.set_realtime(None);

        return;
    }

    let spawned = std::thread::Builder::new()
        .name("nodaw-realtime".into())
        .spawn(move || {
            let mut tid = telemetry.audio_thread();

            for _ in 0..200 {
                if tid != 0 {
                    break;
                }

                std::thread::sleep(Duration::from_millis(10));
                tid = telemetry.audio_thread();
            }

            match crate::realtime::promote(tid) {
                Ok(promotion) => telemetry.set_realtime(Some(promotion)),
                Err(reason) => {
                    log_realtime_once(&reason);
                    telemetry.set_realtime(None);
                }
            }
        });

    if spawned.is_err() {
        log_realtime_once("could not start the promotion thread");
    }
}

fn log_realtime_once(reason: &str) {
    static LOGGED: std::sync::Once = std::sync::Once::new();

    LOGGED.call_once(|| eprintln!("[nodaw] playback runs without realtime priority: {reason}"));
}

fn build_stream<T>(
    device: &cpal::Device,
    config: StreamConfig,
    mut state: CallbackState,
    failed: Arc<AtomicBool>,
    error_telemetry: Arc<Telemetry>,
) -> Result<cpal::Stream, String>
where
    T: SizedSample + FromSample<f32> + Send + 'static,
{
    device
        .build_output_stream(
            config,
            move |data: &mut [T], _: &cpal::OutputCallbackInfo| {
                if data.len() > state.convert_buffer.len() {
                    for target in data.iter_mut() {
                        *target = T::from_sample(0.0f32);
                    }

                    return;
                }

                let mut convert_buffer = std::mem::take(&mut state.convert_buffer);

                state.render(&mut convert_buffer[..data.len()]);

                for (target, source) in data.iter_mut().zip(convert_buffer.iter()) {
                    *target = T::from_sample(*source);
                }

                state.convert_buffer = convert_buffer;
            },
            move |error| {
                if matches!(error.kind(), cpal::ErrorKind::Xrun) {
                    error_telemetry.count_xrun();
                } else {
                    failed.store(true, Ordering::Relaxed);
                }
            },
            None,
        )
        .map_err(|error| format!("cannot open output stream: {error}"))
}

fn pick_config(
    device: &cpal::Device,
    buffer_frames: u32,
) -> Result<(StreamConfig, SampleFormat), String> {
    let mut fallback: Option<(StreamConfig, SampleFormat)> = None;

    if let Ok(ranges) = device.supported_output_configs() {
        for range in ranges {
            if range.channels() < 2 {
                continue;
            }

            let config = StreamConfig {
                channels: 2,
                sample_rate: ENGINE_SAMPLE_RATE,
                buffer_size: pick_buffer(range.buffer_size(), buffer_frames),
            };
            let format = range.sample_format();
            let at_48k = range.min_sample_rate() <= ENGINE_SAMPLE_RATE
                && ENGINE_SAMPLE_RATE <= range.max_sample_rate();

            if at_48k && format == SampleFormat::F32 {
                return Ok((config, format));
            }

            if at_48k
                && fallback.is_none()
                && matches!(format, SampleFormat::I16 | SampleFormat::I32)
            {
                fallback = Some((config, format));
            }
        }
    }

    if let Some(fallback) = fallback {
        return Ok(fallback);
    }

    let supported = device
        .default_output_config()
        .map_err(|error| format!("no output config: {error}"))?;
    let format = supported.sample_format();

    if !matches!(
        format,
        SampleFormat::F32 | SampleFormat::I16 | SampleFormat::I32
    ) {
        return Err(format!(
            "device sample format {format:?} is not supported (F32/I16/I32)"
        ));
    }

    let config = StreamConfig {
        channels: 2.min(supported.channels()),
        sample_rate: supported.sample_rate(),
        buffer_size: BufferSize::Default,
    };

    Ok((config, format))
}

fn pick_buffer(size: &SupportedBufferSize, requested: u32) -> BufferSize {
    match size {
        SupportedBufferSize::Range { min, max } => BufferSize::Fixed(requested.clamp(*min, *max)),
        SupportedBufferSize::Unknown => BufferSize::Default,
    }
}

struct BoundaryResampler {
    resampler: Fft<f64>,
    input: InterleavedOwned<f64>,
    output: InterleavedOwned<f64>,
    input_fill: usize,
    leftover: VecDeque<f32>,
    delay_remaining: usize,
}

impl BoundaryResampler {
    fn new(from: u32, to: u32) -> Result<Self, String> {
        let resampler = Fft::<f64>::new(from as usize, to as usize, 1024, 2, FixedSync::Both)
            .map_err(|error| format!("cannot create resampler: {error}"))?;
        let input_frames = resampler.input_frames_next();
        let output_frames = resampler.output_frames_next();
        let delay = resampler.output_delay();

        Ok(Self {
            resampler,
            input: InterleavedOwned::new(0.0, 2, input_frames),
            output: InterleavedOwned::new(0.0, 2, output_frames),
            input_fill: 0,
            leftover: VecDeque::with_capacity(output_frames * 4),
            delay_remaining: delay,
        })
    }

    fn push(&mut self, input: &[f32]) {
        for frame in input.chunks_exact(2) {
            let _ = self
                .input
                .write_sample(0, self.input_fill, &(frame[0] as f64));
            let _ = self
                .input
                .write_sample(1, self.input_fill, &(frame[1] as f64));
            self.input_fill += 1;

            if self.input_fill == self.resampler.input_frames_next() {
                self.flush_chunk();
            }
        }
    }

    fn pull(&mut self, out: &mut [f32]) {
        for sample in out.iter_mut() {
            *sample = self.leftover.pop_front().unwrap_or(0.0);
        }
    }

    fn flush_chunk(&mut self) {
        let succeeded = self
            .resampler
            .process_into_buffer(&self.input, &mut self.output, None)
            .is_ok();

        if !succeeded {
            self.input_fill = 0;

            return;
        }

        let produced = self.output.frames();

        for frame in 0..produced {
            let left = self.output.read_sample(0, frame).unwrap_or(0.0) as f32;
            let right = self.output.read_sample(1, frame).unwrap_or(0.0) as f32;

            if self.delay_remaining > 0 {
                self.delay_remaining -= 1;

                continue;
            }

            if self.leftover.len() + 2 > self.leftover.capacity() {
                self.leftover.pop_front();
                self.leftover.pop_front();
            }

            self.leftover.push_back(left);
            self.leftover.push_back(right);
        }

        self.input_fill = 0;
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use assert_no_alloc::AllocDisabler;

    use nodaw_dsp::engine::{
        bounded, chase_events, plan_track_index, Engine, OutputMode, PreparedDiff, Producer,
        Reclaimed,
    };
    use nodaw_dsp::plan::RenderPlan;
    use nodaw_dsp::testing::{checksum, fixture_plan};

    use super::BoundaryResampler;
    use crate::playback::control::EngineUpdate;
    use crate::playback::telemetry::Telemetry;

    #[global_allocator]
    static ALLOCATOR: AllocDisabler = AllocDisabler;

    struct Harness {
        state: super::CallbackState,
        updates: Producer<EngineUpdate>,
        reclaimed: nodaw_dsp::engine::Consumer<Reclaimed>,
    }

    fn harness(plan: &RenderPlan, playing: bool, loop_range: Option<(u64, u64)>) -> Harness {
        let (updates, queue) = bounded::<EngineUpdate>(64);
        let (reclaimed_tx, reclaimed_rx) = bounded::<Reclaimed>(32);

        Harness {
            state: super::CallbackState {
                engine: Engine::new(plan, OutputMode::Export).expect("engine"),
                updates: queue,
                reclaimed: reclaimed_tx,
                overflow: Vec::with_capacity(8),
                telemetry: Arc::new(Telemetry::new()),
                playing,
                loop_range,
                loop_chase: Vec::new(),
                resampler: None,
                engine_buffer: vec![0.0; super::MAX_DEVICE_FRAMES * 4 * 2],
                convert_buffer: vec![0.0; super::MAX_DEVICE_FRAMES * 4 * 2],
                callback_budget_micros: 5_333,
                device_rate: 48_000,
                reclaim_signal: super::reclaim_signal(),
                preview_frames: 0,
                tail: nodaw_dsp::tail::TailWatch::new(),
                thread_reported: false,
            },
            updates,
            reclaimed: reclaimed_rx,
        }
    }

    #[test]
    fn loop_length_is_exact_for_every_buffer_size() {
        let plan = fixture_plan();
        let loop_frames = 48_000u64;
        let total = (loop_frames * 3) as usize;

        let mut hashes = Vec::new();

        for block in [64usize, 256, 1_024, 8_192] {
            let mut harness = harness(&plan, true, Some((0, loop_frames)));
            let mut output = vec![0.0f32; total * 2];
            let mut buffer = vec![0.0f32; block * 2];
            let mut position = 0usize;

            while position < total {
                let frames = block.min(total - position);

                harness.state.render(&mut buffer[..frames * 2]);
                output[position * 2..(position + frames) * 2]
                    .copy_from_slice(&buffer[..frames * 2]);
                position += frames;
            }

            hashes.push(checksum(&output));
        }

        assert_eq!(hashes[0], hashes[1], "block 64 vs 256 diverged");
        assert_eq!(hashes[1], hashes[2], "block 256 vs 1024 diverged");
        assert_eq!(hashes[2], hashes[3], "block 1024 vs 8192 diverged");
    }

    #[test]
    fn unlooped_playback_stops_once_the_tail_is_inaudible() {
        let plan = fixture_plan();
        let mut harness = harness(&plan, true, None);
        let mut buffer = vec![0.0f32; 1_024 * 2];
        let mut after_last_bar = 0u64;

        harness.state.engine.seek(plan.duration_frames);

        while harness.state.playing && after_last_bar < super::END_TAIL_MAX_FRAMES {
            harness.state.render(&mut buffer);
            after_last_bar += 1_024;
        }

        assert!(!harness.state.playing);
        assert!(
            after_last_bar < super::END_TAIL_MAX_FRAMES,
            "stopped only at the cap ({after_last_bar} frames)"
        );
        assert_eq!(harness.state.engine.frame(), 0);
    }

    #[test]
    fn unlooped_playback_stops_and_rewinds_at_the_longest_tail() {
        let plan = fixture_plan();
        let song_end = plan.duration_frames + super::END_TAIL_MAX_FRAMES;
        let mut harness = harness(&plan, true, None);
        let mut buffer = vec![0.0f32; 1_024 * 2];

        harness.state.engine.seek(song_end - 512);

        assert_no_alloc::assert_no_alloc(|| {
            harness.state.render(&mut buffer);
        });

        assert!(!harness.state.playing);
        assert_eq!(harness.state.engine.frame(), 0);
        assert!(harness.state.telemetry.take_reached_end());
    }

    #[test]
    fn callback_render_never_allocates_across_updates() {
        let plan = fixture_plan();
        let mut harness = harness(&plan, true, Some((0, 96_000)));
        let mut buffer = vec![0.0f32; 512 * 2];

        let params = PreparedDiff::track_params(0, Some(-6.0), Some(0.25), None, None);
        let in_range: Vec<nodaw_dsp::plan::PlanEvent> = plan
            .events
            .iter()
            .filter(|event| event.frame < 48_000)
            .cloned()
            .collect();
        let events = PreparedDiff::events_range(&plan_track_index(&plan), 0, 48_000, &in_range)
            .expect("patch");
        let swap_chase = chase_events(&plan, 24_000);
        let seek_chase = chase_events(&plan, 72_000);
        let prepared = Engine::prepare(&plan, OutputMode::Export).expect("prepare");
        let mut parked: Vec<Reclaimed> = (0..48).map(|_| Reclaimed::Events(Vec::new())).collect();

        assert_no_alloc::assert_no_alloc(|| {
            harness.state.render(&mut buffer);

            let _ = harness.updates.try_push(EngineUpdate::Diff(params));
            harness.state.render(&mut buffer);

            let _ = harness.updates.try_push(EngineUpdate::Diff(events));
            harness.state.render(&mut buffer);

            let _ = harness
                .updates
                .try_push(EngineUpdate::Swap(prepared, 0, swap_chase));
            harness.state.render(&mut buffer);

            let _ = harness.updates.try_push(EngineUpdate::Seek {
                frame: 72_000,
                chase: seek_chase,
            });
            harness.state.render(&mut buffer);

            while let Some(item) = parked.pop() {
                harness.state.park(item);
            }
        });

        drop(parked);

        while harness.reclaimed.try_pop().is_some() {}
        harness.state.overflow.clear();
        assert!(harness.state.telemetry.leaked_reclaims() >= 8);
    }

    #[test]
    fn boundary_resampler_converts_a_frame_budget_without_gaps() {
        let mut resampler = BoundaryResampler::new(48_000, 44_100).expect("resampler");
        let mut output = vec![0.0f32; 512 * 2];
        let mut seen = 0.0f32;

        for step in 0..64 {
            let input: Vec<f32> = (0..600 * 2)
                .map(|index| ((step * 600 * 2 + index) as f32 * 0.01).sin() * 0.5)
                .collect();

            resampler.push(&input);
            resampler.pull(&mut output);
            seen += output.iter().map(|sample| sample.abs()).sum::<f32>();
        }

        assert!(seen > 0.0, "resampler produced silence");
        assert!(output.iter().all(|sample| sample.is_finite()));
    }
}

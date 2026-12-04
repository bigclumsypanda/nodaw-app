use std::sync::atomic::{AtomicBool, AtomicU64};
use std::sync::Arc;
use std::time::Instant;

use nodaw_dsp::offline::{
    write_wav, OfflineError, OfflineRenderJob, OfflineRenderOptions, OfflineRenderer, SampleFormat,
};
use nodaw_dsp::testing::fixture_plan;

#[test]
fn renders_much_faster_than_realtime() {
    let plan = fixture_plan();
    let seconds = plan.duration_frames as f64 / 48_000.0;
    let mut renderer = OfflineRenderer::new(
        &plan,
        OfflineRenderOptions {
            block_frames: 512,
            max_tail_seconds: 2.0,
        },
    )
    .expect("renderer");
    let cancel = AtomicBool::new(false);
    let started = Instant::now();
    let samples = renderer.render(&cancel, &mut |_, _| {}).expect("render");
    let elapsed = started.elapsed().as_secs_f64();

    assert!(samples.len() >= plan.duration_frames as usize * 2);
    assert!(elapsed > 0.0);

    let ratio = seconds / elapsed;

    assert!(ratio >= 10.0, "offline render only {ratio:.1}x realtime");

    assert!(samples.len() > plan.duration_frames as usize * 2);
}

#[test]
fn rendering_is_deterministic_for_any_block_size() {
    let plan = fixture_plan();
    let mut hashes = Vec::new();

    for block in [64usize, 512, 4_096] {
        let mut renderer = OfflineRenderer::new(
            &plan,
            OfflineRenderOptions {
                block_frames: block,
                max_tail_seconds: 0.5,
            },
        )
        .expect("renderer");
        let cancel = AtomicBool::new(false);
        let samples = renderer.render(&cancel, &mut |_, _| {}).expect("render");

        hashes.push(nodaw_dsp::testing::checksum(&samples));
    }

    assert_eq!(hashes[0], hashes[1]);
    assert_eq!(hashes[1], hashes[2]);
}

#[test]
fn cancellation_stops_the_render() {
    let plan = fixture_plan();
    let mut renderer =
        OfflineRenderer::new(&plan, OfflineRenderOptions::default()).expect("renderer");
    let cancel = AtomicBool::new(true);
    let result = renderer.render(&cancel, &mut |_, _| {});

    assert!(matches!(result, Err(OfflineError::Cancelled)));
}

#[test]
fn writes_every_format_and_resamples() {
    let directory = tempfile::tempdir().expect("tempdir");
    let frames = 4_800usize;
    let mut samples = Vec::with_capacity(frames * 2);

    for index in 0..frames * 2 {
        samples.push((index as f32 * 0.01).sin() * 0.5);
    }

    for (format, bits, sample_format) in [
        (SampleFormat::F32, 32, hound::SampleFormat::Float),
        (SampleFormat::I24, 24, hound::SampleFormat::Int),
        (SampleFormat::I16, 16, hound::SampleFormat::Int),
    ] {
        let path = directory.path().join(format!("out-{bits}.wav"));
        write_wav(&path, &samples, format, 48_000).expect("write wav");
        let reader = hound::WavReader::open(&path).expect("read wav");
        let spec = reader.spec();

        assert_eq!(spec.channels, 2);
        assert_eq!(spec.sample_rate, 48_000);
        assert_eq!(spec.bits_per_sample, bits);
        assert_eq!(spec.sample_format, sample_format);
    }

    let path = directory.path().join("out-44k.wav");
    write_wav(&path, &samples, SampleFormat::I16, 44_100).expect("resample");
    let reader = hound::WavReader::open(&path).expect("read resampled");
    let resampled_frames = reader.len() as usize / 2;
    let expected = (frames as f64 * 44_100.0 / 48_000.0).round() as usize;

    assert!(
        (resampled_frames as i64 - expected as i64).unsigned_abs() < 64,
        "expected about {expected} frames, got {resampled_frames}"
    );
}

#[test]
fn integer_wavs_are_deterministic() {
    let directory = tempfile::tempdir().expect("tempdir");
    let samples: Vec<f32> = (0..2_000)
        .map(|index| (index as f32 * 0.02).sin() * 0.8)
        .collect();
    let first = directory.path().join("first.wav");
    let second = directory.path().join("second.wav");
    write_wav(&first, &samples, SampleFormat::I16, 48_000).expect("first");
    write_wav(&second, &samples, SampleFormat::I16, 48_000).expect("second");

    let first_bytes = std::fs::read(&first).expect("read");
    let second_bytes = std::fs::read(&second).expect("read");

    assert_eq!(first_bytes, second_bytes);
}

#[test]
fn progress_and_frame_accounting() {
    let plan = fixture_plan();
    let mut renderer =
        OfflineRenderer::new(&plan, OfflineRenderOptions::default()).expect("renderer");
    let cancel = AtomicBool::new(false);
    let mut blocks = 0usize;
    let mut expected = 0u64;
    let samples = renderer
        .render(&cancel, &mut |processed, block| {
            assert_eq!(processed, expected);
            expected += (block.len() / 2) as u64;
            blocks += 1;
        })
        .expect("render");

    assert!(blocks > 0);
    assert!(samples.len() >= plan.duration_frames as usize * 2);
}

#[test]
fn worker_thread_writes_a_wav_and_rejects_stale_revisions() {
    let plan = fixture_plan();
    let options = OfflineRenderOptions {
        block_frames: 512,
        max_tail_seconds: 0.5,
    };
    let directory = tempfile::tempdir().expect("tempdir");
    let path = directory.path().join("job.wav");
    let current = Arc::new(AtomicU64::new(7));
    let job = OfflineRenderJob::spawn_to_wav(
        path.clone(),
        plan.clone(),
        options,
        SampleFormat::F32,
        48_000,
        7,
        Arc::clone(&current),
    )
    .expect("spawn");
    let summary = job.join().expect("join");

    assert!(summary.frames >= plan.duration_frames);
    let reader = hound::WavReader::open(&path).expect("read wav");
    assert_eq!(reader.len() as u64 / 2, summary.frames);

    let mut sync = OfflineRenderer::new(&plan, options).expect("renderer");
    let cancel = AtomicBool::new(false);
    let samples = sync.render(&cancel, &mut |_, _| {}).expect("render");
    let difference = (summary.frames as i64 - (samples.len() / 2) as i64).abs();

    assert!(
        difference <= 1_024,
        "streamed length drifted by {difference}"
    );

    let current = Arc::new(AtomicU64::new(8));
    let job = OfflineRenderJob::spawn_to_wav(
        path.clone(),
        plan.clone(),
        options,
        SampleFormat::F32,
        48_000,
        7,
        current,
    )
    .expect("spawn");
    assert!(matches!(job.join(), Err(OfflineError::Stale)));

    let current = Arc::new(AtomicU64::new(7));
    let job = OfflineRenderJob::spawn_to_wav(
        path,
        plan.clone(),
        options,
        SampleFormat::I16,
        44_100,
        7,
        current,
    )
    .expect("spawn");
    job.cancel();
    assert!(matches!(job.join(), Err(OfflineError::Cancelled)));
}

#[test]
fn parallel_tracks_render_the_same_samples_as_a_serial_pass() {
    use nodaw_dsp::engine::{Engine, OutputMode};

    let plan = fixture_plan();
    let render = |parallel: bool| {
        let mut engine = Engine::new(&plan, OutputMode::Export).expect("engine");
        let mut output = vec![0.0f32; plan.duration_frames as usize * 2];

        if parallel {
            engine.render_tracks_in_parallel();
        }

        for chunk in output.chunks_mut(1_024) {
            engine.process(chunk);
        }

        output
    };
    let serial = render(false);
    let parallel = render(true);

    assert!(serial.iter().any(|sample| *sample != 0.0));
    assert!(
        serial
            .iter()
            .zip(&parallel)
            .all(|(left, right)| left.to_bits() == right.to_bits()),
        "a parallel render must not change a single sample"
    );
}

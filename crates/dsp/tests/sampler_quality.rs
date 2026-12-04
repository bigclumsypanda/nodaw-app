use std::path::Path;

use nodaw_dsp::sampler::wav::load_wav;

fn write_wav_f32(path: &Path, frequency: f32, amplitude: f32, frames: usize, rate: u32) {
    let spec = hound::WavSpec {
        channels: 1,
        sample_rate: rate,
        bits_per_sample: 32,
        sample_format: hound::SampleFormat::Float,
    };
    let mut writer = hound::WavWriter::create(path, spec).expect("wav");

    for index in 0..frames {
        let value =
            libm::sinf(index as f32 / rate as f32 * frequency * core::f32::consts::TAU) * amplitude;

        writer.write_sample(value).expect("sample");
    }

    writer.finalize().expect("finalize");
}

fn write_wav_i8(path: &Path, frequency: f32, amplitude: f32, frames: usize) {
    let spec = hound::WavSpec {
        channels: 1,
        sample_rate: 48_000,
        bits_per_sample: 8,
        sample_format: hound::SampleFormat::Int,
    };
    let mut writer = hound::WavWriter::create(path, spec).expect("wav");

    for index in 0..frames {
        let value = libm::sinf(index as f32 / 48_000.0 * frequency * core::f32::consts::TAU)
            * amplitude
            * 127.0;

        writer.write_sample(value as i8).expect("sample");
    }

    writer.finalize().expect("finalize");
}

fn goertzel(samples: &[f32], frequency: f32, sample_rate: f32) -> f32 {
    let omega = core::f64::consts::TAU * (frequency as f64) / (sample_rate as f64);
    let coeff = 2.0 * omega.cos();
    let mut s1 = 0.0f64;
    let mut s2 = 0.0f64;

    for &sample in samples {
        let s0 = sample as f64 + coeff * s1 - s2;
        s2 = s1;
        s1 = s0;
    }

    ((s1 * s1 + s2 * s2 - coeff * s1 * s2).max(0.0)).sqrt() as f32
}

fn rms(samples: &[f32]) -> f32 {
    if samples.is_empty() {
        return 0.0;
    }

    (samples.iter().map(|sample| sample * sample).sum::<f32>() / samples.len() as f32).sqrt()
}

fn tone_snr(samples: &[f32], frequency: f32, sample_rate: f32) -> f32 {
    let trim = 2_000.min(samples.len() / 4);
    let window = &samples[trim..samples.len() - trim];
    let signal = goertzel(window, frequency, sample_rate);
    let signal_power = signal * signal / (window.len() as f32 * window.len() as f32 / 4.0);
    let total_power = rms(window).powi(2);

    10.0 * libm::log10f((signal_power / (total_power - signal_power).max(1.0e-12)).max(1.0e-12))
}

#[test]
fn eight_bit_wavs_decode_at_the_right_level() {
    let root = tempfile::tempdir().expect("temp");
    let path = root.path().join("tone8.wav");

    write_wav_i8(&path, 500.0, 0.9, 9_600);

    let data = load_wav(&path, 48_000).expect("8-bit wav");

    assert_eq!(data.frames, 9_600);
    let peak = data
        .data
        .iter()
        .fold(0.0f32, |peak, sample| peak.max(sample.abs()));

    assert!(
        (0.85..=0.95).contains(&peak),
        "8-bit WAV decoded at {peak} instead of ~0.9"
    );
}

#[test]
fn load_time_resampling_is_band_limited() {
    let root = tempfile::tempdir().expect("temp");

    for frequency in [1_000.0f32, 5_000.0, 10_000.0] {
        let path = root.path().join(format!("tone{frequency}.wav"));

        write_wav_f32(&path, frequency, 0.5, 44_100, 44_100);

        let data = load_wav(&path, 48_000).expect("resampled wav");
        let snr = tone_snr(&data.data, frequency, 48_000.0);

        println!("[nodaw] resample 44.1k -> 48k at {frequency} Hz: SNR {snr:.1} dB");

        assert!(
            snr > 45.0,
            "resampler SNR at {frequency} Hz is only {snr:.1} dB"
        );
    }
}

#[test]
fn pitch_shifting_uses_interpolated_reads() {
    let root = tempfile::tempdir().expect("temp");
    let path = root.path().join("tone.wav");

    write_wav_f32(&path, 1_000.0, 0.5, 48_000, 48_000);

    let data = load_wav(&path, 48_000).expect("wav");
    let increment = 2.0f64;
    let frames = 24_000;
    let mut output = Vec::with_capacity(frames);

    for index in 0..frames {
        output.push(data.read(index as f64 * increment, 0));
    }

    let signal = goertzel(&output, 2_000.0, 48_000.0) / frames as f32;
    let distortion_1k = goertzel(&output, 1_000.0, 48_000.0) / frames as f32;
    let distortion_3k = goertzel(&output, 3_000.0, 48_000.0) / frames as f32;
    let distortion = distortion_1k.max(distortion_3k);
    let ratio_db = 20.0 * libm::log10f((signal / distortion.max(1.0e-9)).max(1.0e-9));

    println!("[nodaw] octave-up interpolated read: distortion {ratio_db:.1} dB below the tone");

    assert!(
        ratio_db > 35.0,
        "pitch-shifted read distorts too much: {ratio_db:.1} dB"
    );
}

#[cfg(unix)]
#[test]
fn symlinked_samples_cannot_escape_the_content_root() {
    use std::os::unix::fs::symlink;
    use std::sync::Arc;

    use nodaw_dsp::engine::{Engine, OutputMode};
    use nodaw_dsp::factories::DefaultInstrumentFactory;
    use nodaw_dsp::plan::*;
    use nodaw_dsp::sampler::sampler_plan;
    use nodaw_dsp::traits::EngineFactories;

    let outside = tempfile::tempdir().expect("outside");
    let root = tempfile::tempdir().expect("root");

    write_wav_f32(
        &outside.path().join("secret.wav"),
        440.0,
        0.5,
        4_800,
        48_000,
    );
    std::fs::write(
        root.path().join("pack.sfz"),
        "<region> sample=escape/secret.wav key=60 ampeg_sustain=0\n",
    )
    .expect("sfz");
    symlink(outside.path(), root.path().join("escape")).expect("symlink");

    let plan = RenderPlan {
        version: PLAN_VERSION,
        engine: "test".into(),
        gen: 1,
        sample_rate: INTERNAL_SAMPLE_RATE,
        duration_frames: 48_000,
        tempo_map: TempoMap {
            bpm: 120.0,
            changes: Vec::new(),
            meters: None,
        },
        tracks: vec![TrackPlan {
            id: "sampler".into(),
            instrument: sampler_plan("pack.sfz", 0.0),
            gain_db: 0.0,
            pan: 0.0,
            mute: false,
            solo: false,
            bus: "master".into(),
            sends: Vec::new(),
            inserts: Vec::new(),
        }],
        buses: Vec::new(),
        master: MasterPlan {
            gain_db: 0.0,
            inserts: Vec::new(),
        },
        events: Vec::new(),
        automation: Vec::new(),
        dependencies: Vec::new(),
        hash: "symlink-test".into(),
    };
    let Err(error) = Engine::with_factories(
        &plan,
        OutputMode::Export,
        EngineFactories {
            instruments: Arc::new(DefaultInstrumentFactory::new(Some(
                root.path().to_path_buf(),
            ))),
            effects: EngineFactories::default().effects,
        },
    ) else {
        panic!("symlinked sample must be rejected");
    };

    assert!(error.to_string().contains("escapes"), "{error}");
}

#[test]
fn decoded_samples_are_shared_between_instruments() {
    use std::sync::Arc;

    use nodaw_dsp::engine::{Engine, OutputMode};
    use nodaw_dsp::factories::DefaultInstrumentFactory;
    use nodaw_dsp::plan::*;
    use nodaw_dsp::sampler::cache::SampleCache;
    use nodaw_dsp::sampler::sampler_plan;
    use nodaw_dsp::traits::EngineFactories;

    let root = tempfile::tempdir().expect("temp");

    write_wav_f32(&root.path().join("tone.wav"), 440.0, 0.5, 48_000, 48_000);
    std::fs::write(
        root.path().join("one.sfz"),
        "<region> sample=tone.wav key=60 ampeg_sustain=0\n",
    )
    .expect("sfz");

    let plan = RenderPlan {
        version: PLAN_VERSION,
        engine: "test".into(),
        gen: 1,
        sample_rate: INTERNAL_SAMPLE_RATE,
        duration_frames: 48_000,
        tempo_map: TempoMap {
            bpm: 120.0,
            changes: Vec::new(),
            meters: None,
        },
        tracks: vec![TrackPlan {
            id: "sampler".into(),
            instrument: sampler_plan("one.sfz", 0.0),
            gain_db: 0.0,
            pan: 0.0,
            mute: false,
            solo: false,
            bus: "master".into(),
            sends: Vec::new(),
            inserts: Vec::new(),
        }],
        buses: Vec::new(),
        master: MasterPlan {
            gain_db: 0.0,
            inserts: Vec::new(),
        },
        events: Vec::new(),
        automation: Vec::new(),
        dependencies: Vec::new(),
        hash: "cache-test".into(),
    };

    let build = || {
        Engine::with_factories(
            &plan,
            OutputMode::Export,
            EngineFactories {
                instruments: Arc::new(DefaultInstrumentFactory::new(Some(
                    root.path().to_path_buf(),
                ))),
                effects: EngineFactories::default().effects,
            },
        )
        .expect("plan")
    };

    let first = build();
    let (_, frames_after_first) = SampleCache::stats();
    let second = build();
    let (_, frames_after_second) = SampleCache::stats();

    assert!(frames_after_first > 0, "sample was not cached");
    assert_eq!(
        frames_after_first, frames_after_second,
        "the second instrument decoded the same sample again"
    );
    drop(first);
    drop(second);
    assert!(rms(&[1.0]) > 0.0);
}

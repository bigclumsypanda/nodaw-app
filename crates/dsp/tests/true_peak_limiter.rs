use nodaw_dsp::analysis::loudness;
use nodaw_dsp::analysis::true_peak_16x;
use nodaw_dsp::factories::DefaultEffectFactory;
use nodaw_dsp::fx;
use nodaw_dsp::plan::InsertPlan;
use nodaw_dsp::traits::{Effect, EffectFactory};

const RATE: f32 = 48_000.0;
const FRAMES: usize = 24_000;

fn db(linear: f32) -> f32 {
    20.0 * linear.max(1.0e-12).log10()
}

fn engine_true_peak_db(samples: &[f32]) -> f32 {
    db(loudness::measure(samples, RATE).true_peak)
}

fn stereo(mono: &[f32]) -> Vec<f32> {
    let mut samples = Vec::with_capacity(mono.len() * 2);

    for &sample in mono {
        samples.push(sample);
        samples.push(sample);
    }

    samples
}

fn fade_edges(samples: &mut [f32]) {
    let fade = 512.min(samples.len() / 4);

    for index in 0..fade {
        let gain = index as f32 / fade as f32;

        samples[index] *= gain;
        samples[samples.len() - 1 - index] *= gain;
    }
}

fn band_limited_saw(frequency: f32, amplitude: f32) -> Vec<f32> {
    let mut samples = vec![0.0f32; FRAMES];
    let mut harmonic = 1u32;

    while (harmonic as f32) * frequency < RATE * 0.5 {
        let level = amplitude / harmonic as f32;
        let step = core::f32::consts::TAU * frequency * harmonic as f32 / RATE;

        for (index, sample) in samples.iter_mut().enumerate() {
            *sample += level * libm::sinf(step * index as f32);
        }

        harmonic += 1;
    }

    samples
}

fn hard_clip(signal: &[f32], drive: f32) -> Vec<f32> {
    signal
        .iter()
        .map(|sample| (sample * drive).clamp(-1.0, 1.0))
        .collect()
}

fn distorted(signal: &[f32], drive: f32) -> Vec<f32> {
    let normalizer = libm::tanhf(drive);

    signal
        .iter()
        .map(|sample| libm::tanhf(sample * drive) / normalizer)
        .collect()
}

fn bright_noise() -> Vec<f32> {
    let mut state = 0x2545_f491u32;
    let mut raw = vec![0.0f32; FRAMES];

    for sample in &mut raw {
        state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        *sample = (state >> 8) as f32 / (1u32 << 23) as f32 * 2.0 - 1.0;
    }

    let mut samples = vec![0.0f32; FRAMES];

    for index in 1..FRAMES {
        samples[index] = raw[index] - 0.95 * raw[index - 1];
    }

    let peak = samples
        .iter()
        .fold(0.0f32, |peak, sample| peak.max(sample.abs()))
        .max(1.0e-9);

    for sample in &mut samples {
        *sample = *sample / peak * 0.9;
    }

    samples
}

fn sine(frequency: f32, amplitude: f32) -> Vec<f32> {
    (0..FRAMES)
        .map(|index| {
            amplitude * libm::sinf(core::f32::consts::TAU * frequency * index as f32 / RATE)
        })
        .collect()
}

fn mixed(signal: &[f32], other: &[f32], other_level: f32) -> Vec<f32> {
    signal
        .iter()
        .zip(other)
        .map(|(sample, extra)| sample + extra * other_level)
        .collect()
}

fn bright_mix() -> Vec<f32> {
    let bass = band_limited_saw(55.0, 0.55);
    let lead = distorted(&band_limited_saw(220.0, 0.6), 2.0);
    let hats = bright_noise();
    let air = sine(19_000.0, 0.2);
    let mut mix = mixed(&mixed(&mixed(&bass, &lead, 0.5), &hats, 0.25), &air, 1.0);
    let peak = mix
        .iter()
        .fold(0.0f32, |peak, sample| peak.max(sample.abs()))
        .max(1.0e-9);

    for sample in &mut mix {
        *sample = *sample / peak * 0.95;
    }

    fade_edges(&mut mix);

    mix
}

fn limiter(ceiling_db: f32) -> Box<dyn Effect> {
    DefaultEffectFactory
        .create(
            &InsertPlan {
                kind: fx::LIMITER.into(),
                params: fx::params_value(&fx::LimiterParams {
                    ceiling_db,
                    release_ms: 120.0,
                    lookahead_ms: 3.0,
                }),
            },
            RATE,
        )
        .expect("limiter")
}

#[test]
fn estimator_tracks_the_reference_on_bright_content() {
    let saw110 = band_limited_saw(110.0, 1.0);
    let cases: Vec<(&str, Vec<f32>)> = vec![
        ("hard-clipped saw 110", hard_clip(&saw110, 4.0)),
        (
            "distorted saw 220",
            distorted(&band_limited_saw(220.0, 1.0), 3.0),
        ),
        (
            "clipped saw + 18 kHz",
            mixed(&hard_clip(&saw110, 3.0), &sine(18_000.0, 1.0), 0.35),
        ),
        ("bright noise bursts", bright_noise()),
    ];

    for (name, mono) in cases {
        let mut mono = mono;

        fade_edges(&mut mono);

        let samples = stereo(&mono);
        let engine = engine_true_peak_db(&samples);
        let reference = db(true_peak_16x(&samples, 2));

        println!("[nodaw] {name}: engine {engine:.3} dBTP, 16x reference {reference:.3} dBTP");

        assert!(
            engine >= reference - 0.25,
            "{name}: engine {engine:.3} dBTP under-reads the 16x reference {reference:.3} dBTP"
        );
        assert!(
            engine <= reference + 1.5,
            "{name}: engine {engine:.3} dBTP is far above the 16x reference {reference:.3} dBTP"
        );
    }
}

#[test]
fn estimator_tracks_the_reference_on_near_nyquist_sines() {
    for frequency in [20_000.0f32, 23_000.0] {
        let mut mono = sine(frequency, 0.9);

        fade_edges(&mut mono);

        let samples = stereo(&mono);
        let engine = engine_true_peak_db(&samples);
        let reference = db(true_peak_16x(&samples, 2));
        let sample_peak = db(mono
            .iter()
            .fold(0.0f32, |peak, sample| peak.max(sample.abs())));

        println!(
            "[nodaw] {frequency:.0} Hz sine: engine {engine:.3} dBTP, 16x reference {reference:.3} dBTP, sample {sample_peak:.3} dBFS"
        );

        assert!(
            engine >= sample_peak - 0.05,
            "the estimator missed the samples"
        );
        assert!(
            engine >= reference - 0.25,
            "{frequency:.0} Hz: engine {engine:.3} dBTP under-reads {reference:.3} dBTP"
        );
        assert!(
            engine <= reference + 2.0,
            "{frequency:.0} Hz: engine {engine:.3} dBTP is excessively conservative"
        );
    }
}

#[test]
fn limiter_holds_its_ceiling_on_hot_input() {
    let mix = bright_mix();

    for overdrive_db in [0.0f32, 12.0, 18.0, 24.0] {
        let gain = 10.0f32.powf(overdrive_db / 20.0);
        let input = stereo(&mix.iter().map(|sample| sample * gain).collect::<Vec<_>>());
        let mut output = vec![0.0f32; input.len()];
        let mut effect = limiter(-1.0);

        effect.render(&input, &mut output, input.len() / 2, RATE);

        let engine = engine_true_peak_db(&output);
        let reference = db(true_peak_16x(&output, 2));

        println!(
            "[nodaw] limiter -1 dBTP, input +{overdrive_db:.0} dB: engine {engine:.3} dBTP, 16x reference {reference:.3} dBTP"
        );

        assert!(
            reference <= -1.0,
            "+{overdrive_db:.0} dB: reference reads {reference:.3} dBTP, above the -1 dBTP target"
        );
        assert!(
            engine <= -1.0,
            "+{overdrive_db:.0} dB: engine reads {engine:.3} dBTP, above the -1 dBTP target"
        );
        assert!(output.iter().all(|sample| sample.is_finite()));
    }
}

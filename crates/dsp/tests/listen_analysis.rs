use nodaw_dsp::analysis::{loudness, seam, spectrum, METHOD_VERSION};
use nodaw_dsp::plan::*;

const RATE: f32 = 48_000.0;

fn sine(amplitude: f32, frequency: f32, frames: usize, channels: usize) -> Vec<f32> {
    let mut samples = Vec::with_capacity(frames * channels);

    for index in 0..frames {
        let value =
            libm::sinf(core::f32::consts::TAU * frequency * index as f32 / RATE) * amplitude;

        for _ in 0..channels {
            samples.push(value);
        }
    }

    samples
}

fn expected_lufs(amplitude: f32, channels: usize) -> f32 {
    let sum = channels as f32 * amplitude * amplitude * 0.5;

    10.0 * libm::log10f(sum)
}

#[test]
fn integrated_loudness_matches_the_bs1770_formula() {
    for amplitude in [0.1f32, 0.03] {
        let samples = sine(amplitude, 1_000.0, 48_000 * 4, 2);
        let metrics = loudness::measure(&samples, RATE);
        let expected = expected_lufs(amplitude, 2);

        assert!(
            (metrics.integrated_lufs.expect("gated") - expected).abs() < 0.3,
            "amplitude {amplitude}: got {:?}, expected {expected}",
            metrics.integrated_lufs
        );
    }
}

#[test]
fn gating_ignores_silence_and_quiet_sections() {
    let loud = sine(0.1, 1_000.0, 48_000 * 3, 2);
    let metrics = loudness::measure(&loud, RATE);

    let mut with_silence = loud.clone();

    with_silence.extend(std::iter::repeat_n(0.0f32, 48_000 * 2 * 4));

    let gated = loudness::measure(&with_silence, RATE);

    assert!(
        (gated.integrated_lufs.expect("gated") - metrics.integrated_lufs.expect("gated")).abs()
            < 0.3,
        "silence changed the gated integrated loudness: {:?} vs {:?}",
        gated.integrated_lufs,
        metrics.integrated_lufs
    );

    let quiet = sine(0.001, 1_000.0, 48_000 * 2, 2);
    let mut mixed = loud.clone();

    mixed.extend(quiet);

    let relative = loudness::measure(&mixed, RATE);

    assert!(
        (relative.integrated_lufs.expect("gated") - metrics.integrated_lufs.expect("gated")).abs()
            < 0.3,
        "quiet section moved the integrated loudness: {:?} vs {:?}",
        relative.integrated_lufs,
        metrics.integrated_lufs
    );
}

#[test]
fn true_peak_sees_inter_sample_peaks() {
    let samples = sine(0.9, 12_000.0, 48_000, 2);
    let metrics = loudness::measure(&samples, RATE);

    assert!(
        metrics.true_peak > metrics.sample_peak,
        "true peak {} did not exceed sample peak {}",
        metrics.true_peak,
        metrics.sample_peak
    );
    assert!(metrics.true_peak < 1.05, "true peak {}", metrics.true_peak);

    let clean = loudness::measure(&sine(0.5, 1_000.0, 48_000, 2), RATE);

    assert!(
        (clean.true_peak - 0.5).abs() < 0.02,
        "true peak of a 0.5 sine is {}",
        clean.true_peak
    );
}

#[test]
fn spectrogram_places_tones_in_the_right_band() {
    let samples = sine(0.5, 1_000.0, 48_000, 2);
    let spectrogram = spectrum::spectrogram(&samples, RATE);

    assert_eq!(spectrogram.bands, spectrum::MEL_BANDS);
    assert!(spectrogram.frames > 80);
    assert!(
        spectrogram
            .data_db
            .iter()
            .all(|value| (spectrum::DB_FLOOR..=0.0).contains(value)),
        "spectrogram left the fixed dB scale"
    );

    let expected = (0..spectrogram.bands)
        .max_by(|left, right| {
            let left_value = spectrogram.data_db[spectrogram.frames / 2 * spectrogram.bands + left];
            let right_value =
                spectrogram.data_db[spectrogram.frames / 2 * spectrogram.bands + right];

            left_value.total_cmp(&right_value)
        })
        .expect("bands");
    assert!(
        (13..18).contains(&expected),
        "1 kHz peaked in band {expected}"
    );
}

#[test]
fn transients_find_burst_onsets() {
    let mut samples = vec![0.0f32; 48_000 * 2];

    for index in 0..9_600 {
        let value = libm::sinf(core::f32::consts::TAU * 2_000.0 * index as f32 / RATE) * 0.8;

        samples[(24_000 + index) * 2] = value;
        samples[(24_000 + index) * 2 + 1] = value;
    }

    let found = spectrum::transients(&samples);

    assert!(!found.is_empty(), "no transients found");
    assert!(
        found
            .iter()
            .any(|transient| transient.frame.abs_diff(24_000) < 1_500),
        "burst onset not detected: {:?}",
        found
            .iter()
            .map(|transient| transient.frame)
            .collect::<Vec<_>>()
    );
}

#[test]
fn seam_metric_separates_periodic_and_broken_loops() {
    let period = 4 * 48_000 / 1_000;
    let mut periodic = Vec::new();

    for index in 0..period * 2 {
        let value = libm::sinf(core::f32::consts::TAU * 1_000.0 * index as f32 / RATE) * 0.5;

        periodic.push(value);
        periodic.push(value);
    }

    let clean = seam::seam(&periodic, period).expect("seam");

    assert!(clean.delta < 0.15, "periodic delta {}", clean.delta);
    assert!(clean.period_rms < 0.05, "periodic rms {}", clean.period_rms);

    let mut broken = periodic.clone();

    for sample in broken.iter_mut().skip(period * 2) {
        *sample = -*sample * 0.9;
    }

    let dirty = seam::seam(&broken, period).expect("seam");

    assert!(
        dirty.period_rms > clean.period_rms * 5.0,
        "broken loop looked periodic"
    );
}

fn tone_plan() -> RenderPlan {
    RenderPlan {
        version: PLAN_VERSION,
        engine: "analysis-test".into(),
        gen: 1,
        sample_rate: INTERNAL_SAMPLE_RATE,
        duration_frames: 96_000,
        tempo_map: TempoMap {
            bpm: 120.0,
            changes: Vec::new(),
            meters: None,
        },
        tracks: vec![TrackPlan {
            id: "tone".into(),
            instrument: InstrumentPlan {
                kind: "testSine".into(),
                gain_db: 0.0,
                params: serde_json::json!({ "envelope": { "attackS": 0.001, "decayS": 0.01, "sustain": 1.0, "releaseS": 0.05 }, "filter": { "kind": "lowpass", "cutoffHz": 8000.0, "resonance": 0.7 } }),
            },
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
        events: vec![
            PlanEvent {
                frame: 0,
                kind: PlanEventKind::NoteOn {
                    track: "tone".into(),
                    id: 1,
                    pitch: 69,
                    velocity: 100,
                    articulation: None,
                    glide: false,
                },
            },
            PlanEvent {
                frame: 90_000,
                kind: PlanEventKind::NoteOff {
                    track: "tone".into(),
                    id: 1,
                    pitch: 69,
                },
            },
        ],
        automation: Vec::new(),
        dependencies: Vec::new(),
        hash: "analysis-test".into(),
    }
}

#[test]
fn render_range_matches_the_full_render_slice() {
    let plan = tone_plan();
    let full = nodaw_dsp::testing::render_frames(&plan, 48_000, 4_096);
    let slice = nodaw_dsp::analysis::render_range(&plan, 9_600, 19_200, 0).expect("range");

    assert_eq!(slice.len(), 9_600 * 2);
    assert!(slice.iter().all(|sample| sample.is_finite()));
    assert!(
        slice.iter().any(|sample| sample.abs() > 0.01),
        "range render is silent"
    );
    let head = nodaw_dsp::analysis::render_range(&plan, 0, 9_600, 0).expect("head");

    assert_eq!(head, full[..9_600 * 2].to_vec());
    assert_eq!(METHOD_VERSION, "analysis-v1");
}

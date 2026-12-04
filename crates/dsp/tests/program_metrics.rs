use nodaw_dsp::analysis::{loudness, program};

const RATE: f32 = 48_000.0;

fn sine(seconds: f32, amplitude: f32, right_sign: f32) -> Vec<f32> {
    let frames = (seconds * RATE) as usize;
    let mut out = Vec::with_capacity(frames * 2);

    for frame in 0..frames {
        let value =
            amplitude * libm::sinf(2.0 * std::f32::consts::PI * 1_000.0 * frame as f32 / RATE);

        out.push(value);
        out.push(right_sign * value);
    }

    out
}

#[test]
fn steady_tone_has_no_loudness_range_and_a_sine_crest() {
    let tone = sine(10.0, 0.5, 1.0);
    let range = loudness::loudness_range(&tone, RATE).expect("range of a 10 s tone");
    let metrics = program::measure(&tone);

    assert!(range < 0.1, "steady tone range {range}");
    assert!((metrics.crest_factor_db.expect("crest") - 3.01).abs() < 0.05);
    assert!((metrics.stereo_correlation.expect("correlation") - 1.0).abs() < 1e-4);
}

#[test]
fn a_twenty_db_step_reads_as_a_wide_range() {
    let mut material = sine(10.0, 0.5, 1.0);

    material.extend(sine(10.0, 0.05, 1.0));

    let range = loudness::loudness_range(&material, RATE).expect("range");

    assert!((range - 20.0).abs() < 1.0, "step range {range}");
}

#[test]
fn opposite_phase_and_silence_are_reported_explicitly() {
    let inverted = program::measure(&sine(1.0, 0.5, -1.0));
    let silence = program::measure(&vec![0.0; 96_000]);

    assert!((inverted.stereo_correlation.expect("correlation") + 1.0).abs() < 1e-4);
    assert_eq!(silence.rms_dbfs, None);
    assert_eq!(silence.crest_factor_db, None);
    assert_eq!(silence.stereo_correlation, None);
    assert_eq!(loudness::loudness_range(&vec![0.0; 960_000], RATE), None);
    assert_eq!(loudness::loudness_range(&sine(2.0, 0.5, 1.0), RATE), None);
}

#[test]
fn loud_sections_read_the_chorus_not_the_quiet_intro_or_one_hit() {
    let mut song = sine(20.0, 0.05, 1.0);

    song.extend(sine(10.0, 0.5, 1.0));
    song.extend(sine(20.0, 0.05, 1.0));

    let chorus = loudness::measure(&sine(10.0, 0.5, 1.0), RATE)
        .integrated_lufs
        .expect("chorus");
    let loud = loudness::loud_sections_lufs(&song).expect("loud sections");

    assert!(
        (loud - chorus).abs() < 0.5,
        "loud sections {loud} vs chorus {chorus}"
    );
    assert!(loudness::loud_sections_lufs(&vec![0.0; 96_000]).is_none());

    let short = loudness::loud_sections_lufs(&sine(1.0, 0.5, 1.0)).expect("short");

    assert!((short - chorus).abs() < 0.2);
}

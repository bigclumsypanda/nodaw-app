use nodaw_dsp::analysis::event::event_window;

const RATE: f32 = 48_000.0;

fn sine(frequency: f32, seconds: f32, amplitude: f32) -> Vec<f32> {
    let frames = (RATE * seconds) as usize;
    let mut samples = Vec::with_capacity(frames * 2);

    for frame in 0..frames {
        let value =
            amplitude * libm::sinf(core::f32::consts::TAU * frequency * frame as f32 / RATE);

        samples.push(value);
        samples.push(value);
    }

    samples
}

#[test]
fn centroid_tracks_sine_frequencies_within_ten_percent() {
    for frequency in [220.0f32, 1_000.0, 4_000.0] {
        let metrics = event_window(&sine(frequency, 0.5, 0.5), RATE);
        let centroid = metrics.centroid_hz.expect("centroid");
        let error = (centroid - frequency).abs() / frequency;

        assert!(
            error < 0.10,
            "{frequency} Hz reads as {centroid} Hz ({:.0} % off)",
            error * 100.0
        );
    }
}

#[test]
fn measures_duration_attack_and_levels_of_a_burst() {
    let mut samples = vec![0.0f32; (RATE as usize) * 2];
    let start = 4_800usize;
    let burst = 9_600usize;
    let attack = 480usize;

    for frame in 0..burst {
        let gain = if frame < attack {
            frame as f32 / attack as f32
        } else {
            1.0
        };
        let value = 0.5 * gain * libm::sinf(core::f32::consts::TAU * 440.0 * frame as f32 / RATE);
        let index = (start + frame) * 2;

        samples[index] = value;
        samples[index + 1] = value;
    }

    let metrics = event_window(&samples, RATE);
    let duration = metrics.duration_ms.expect("duration");
    let attack_ms = metrics.attack_ms.expect("attack");
    let peak = metrics.peak_dbfs.expect("peak");
    let rms = metrics.rms_dbfs.expect("rms");

    assert!((duration - 200.0).abs() < 5.0, "duration {duration} ms");
    assert!((attack_ms - 9.0).abs() < 4.0, "attack {attack_ms} ms");
    assert!(peak > -8.0 && peak < -5.0, "peak {peak} dBFS");
    assert!(rms < peak, "rms {rms} must sit below peak {peak}");
}

#[test]
fn silence_reports_nulls() {
    let metrics = event_window(&vec![0.0f32; (RATE as usize) * 2], RATE);

    assert_eq!(metrics.duration_ms, None);
    assert_eq!(metrics.rms_dbfs, None);
    assert_eq!(metrics.peak_dbfs, None);
    assert_eq!(metrics.attack_ms, None);
    assert_eq!(metrics.centroid_hz, None);
}

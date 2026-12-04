use nodaw_dsp::plan::Articulation;
use nodaw_dsp::soundfont::fixture::{fixture_soundfont, FIXTURE_SOUNDFONT_PATH};
use nodaw_dsp::soundfont::{soundfont_plan, SoundFontFactory, SoundFontLibrary};
use nodaw_dsp::testing::{checksum, register_fixture_soundfont};
use nodaw_dsp::traits::{Instrument, InstrumentFactory, SplitEvent, SplitEventKind};

const RATE: f32 = 48_000.0;

fn instrument(bank: u16, program: u8) -> Box<dyn Instrument> {
    register_fixture_soundfont();

    SoundFontFactory::new(None)
        .create(
            &soundfont_plan(FIXTURE_SOUNDFONT_PATH, bank, program, 0.0),
            RATE,
        )
        .expect("fixture preset")
}

fn note_on(frame: usize, pitch: u8) -> SplitEvent {
    SplitEvent {
        frame,
        kind: SplitEventKind::NoteOn {
            id: u64::from(pitch),
            pitch,
            velocity: 100,
            articulation: Articulation::Normal,
            glide: false,
        },
    }
}

fn note_off(frame: usize, pitch: u8) -> SplitEvent {
    SplitEvent {
        frame,
        kind: SplitEventKind::NoteOff {
            id: u64::from(pitch),
            pitch,
        },
    }
}

fn render(
    instrument: &mut dyn Instrument,
    events: &[SplitEvent],
    frames: usize,
    block: usize,
) -> Vec<f32> {
    let mut out = vec![0.0f32; frames * 2];

    for start in (0..frames).step_by(block) {
        let end = (start + block).min(frames);
        let local: Vec<SplitEvent> = events
            .iter()
            .filter(|event| event.frame >= start && event.frame < end)
            .map(|event| SplitEvent {
                frame: event.frame - start,
                kind: event.kind,
            })
            .collect();

        instrument.render(&local, &mut out[start * 2..end * 2], RATE);
    }

    out
}

fn frequency(samples: &[f32]) -> f32 {
    let left: Vec<f32> = samples.iter().step_by(2).copied().collect();
    let crossings: Vec<usize> = (1..left.len())
        .filter(|&index| left[index - 1] < 0.0 && left[index] >= 0.0)
        .collect();
    let (Some(first), Some(last)) = (crossings.first(), crossings.last()) else {
        return 0.0;
    };

    (crossings.len() - 1) as f32 * RATE / (last - first) as f32
}

fn rms(samples: &[f32]) -> f32 {
    (samples.iter().map(|sample| sample * sample).sum::<f32>() / samples.len().max(1) as f32).sqrt()
}

#[test]
fn plays_the_preset_at_pitch_and_releases_it() {
    let mut tone = instrument(0, 0);
    let out = render(
        tone.as_mut(),
        &[note_on(0, 69), note_off(24_000, 69)],
        96_000,
        512,
    );

    assert!(
        (frequency(&out[9_600..48_000]) - 440.0).abs() < 1.0,
        "A4 plays {} Hz",
        frequency(&out[9_600..48_000])
    );
    assert!(rms(&out[9_600..48_000]) > 0.01);
    assert!(rms(&out[180_000..]) < 1.0e-4, "the release ends");
    assert!(!tone.is_active());

    let octave = render(tone.as_mut(), &[note_on(0, 81)], 24_000, 512);

    assert!((frequency(&octave[9_600..]) - 880.0).abs() < 2.0);
}

#[test]
fn drum_kits_play_from_the_percussion_bank() {
    let mut kit = instrument(128, 0);
    let out = render(kit.as_mut(), &[note_on(0, 38)], 24_000, 512);

    assert!(
        rms(&out[..4_800]) > rms(&out[8_000..9_600]),
        "the hit decays"
    );
    assert!(rms(&out[..4_800]) > 0.005);
}

#[test]
fn the_stream_does_not_depend_on_the_block_split_or_a_reset() {
    let events = [
        note_on(100, 60),
        note_on(3_001, 64),
        SplitEvent {
            frame: 9_000,
            kind: SplitEventKind::PitchBend { semitones: 1.0 },
        },
        SplitEvent {
            frame: 12_345,
            kind: SplitEventKind::Control {
                controller: 64,
                value: 127,
            },
        },
        note_off(15_000, 60),
        note_off(15_000, 64),
    ];
    let mut reference = instrument(0, 0);
    let expected = checksum(&render(reference.as_mut(), &events, 30_000, 4_096));

    for block in [1, 37, 512] {
        assert_eq!(
            checksum(&render(instrument(0, 0).as_mut(), &events, 30_000, block)),
            expected,
            "block {block}"
        );
    }

    reference.reset();

    assert_eq!(
        checksum(&render(reference.as_mut(), &events, 30_000, 4_096)),
        expected,
        "after reset"
    );
}

#[test]
fn bend_and_volume_reach_the_synthesizer() {
    let bend = SplitEvent {
        frame: 0,
        kind: SplitEventKind::PitchBend { semitones: 12.0 },
    };
    let bent = render(
        instrument(0, 0).as_mut(),
        &[bend, note_on(0, 69)],
        24_000,
        512,
    );
    let quiet = SplitEvent {
        frame: 0,
        kind: SplitEventKind::Control {
            controller: 7,
            value: 30,
        },
    };
    let loud = render(instrument(0, 0).as_mut(), &[note_on(0, 69)], 24_000, 512);
    let soft = render(
        instrument(0, 0).as_mut(),
        &[quiet, note_on(0, 69)],
        24_000,
        512,
    );

    assert!(
        (frequency(&bent[9_600..]) - 880.0).abs() < 2.0,
        "a 12-semitone bend plays {} Hz",
        frequency(&bent[9_600..])
    );
    assert!(rms(&soft[9_600..]) < rms(&loud[9_600..]) * 0.5);
}

#[test]
fn a_repeated_key_retriggers_and_the_last_note_off_releases_it() {
    let mut tone = instrument(0, 0);
    let out = render(
        tone.as_mut(),
        &[note_on(0, 69), note_on(4_800, 69), note_off(9_600, 69)],
        48_000,
        512,
    );

    assert!(
        rms(&out[24_000..28_800]) > 0.01,
        "the second note still sounds after the first note-off"
    );
    assert!(tone.is_active());
}

#[test]
fn bank_modulators_shape_the_tone_by_velocity() {
    let level = |program: u8, velocity: u8| {
        let on = SplitEvent {
            frame: 0,
            kind: SplitEventKind::NoteOn {
                id: 1,
                pitch: 81,
                velocity,
                articulation: Articulation::Normal,
                glide: false,
            },
        };
        let out = render(instrument(0, program).as_mut(), &[on], 24_000, 512);

        assert!(
            out.iter()
                .all(|sample| sample.is_finite() && sample.abs() < 1.0),
            "a negative modulated Q stays stable"
        );

        rms(&out[4_800..])
    };
    let soft = level(1, 30) / level(0, 30);
    let hard = level(1, 127) / level(0, 127);

    assert!(
        hard > soft * 2.0,
        "velocity opens the filter: {hard} vs {soft}"
    );
}

#[test]
fn rejects_missing_presets_and_foreign_bank_data() {
    register_fixture_soundfont();

    let missing = SoundFontFactory::new(None)
        .create(&soundfont_plan(FIXTURE_SOUNDFONT_PATH, 0, 5, 0.0), RATE);
    let mut vorbis = fixture_soundfont();
    let smpl = vorbis
        .windows(4)
        .position(|window| window == b"smpl")
        .expect("smpl chunk")
        + 8;

    vorbis[smpl..smpl + 4].copy_from_slice(b"OggS");

    assert!(missing.err().unwrap_or_default().contains("no preset 0:5"));
    assert!(
        SoundFontLibrary::register("test/vorbis.sf3", &vorbis).is_err(),
        "SF3 sample data is refused"
    );
    assert!(SoundFontLibrary::register("test/garbage.sf2", b"RIFF\x04\0\0\0sfbk").is_err());
    assert!(SoundFontLibrary::register("../escape.sf2", &fixture_soundfont()).is_err());
}

#[test]
fn reads_only_listed_bank_files_from_a_pack() {
    let root = tempfile::tempdir().expect("content root");
    let pack = root.path().join("gm-test");
    let bytes = fixture_soundfont();

    std::fs::create_dir_all(&pack).expect("pack dir");
    std::fs::write(pack.join("bank.sf2"), &bytes).expect("bank");
    std::fs::write(pack.join("other.sf2"), &bytes).expect("unlisted bank");
    std::fs::write(
        pack.join("pack.json"),
        format!(
            r#"{{"files":[{{"path":"bank.sf2","bytes":{}}}]}}"#,
            bytes.len()
        ),
    )
    .expect("manifest");

    let factory = SoundFontFactory::new(Some(root.path().to_path_buf()));
    let listed = factory.create(&soundfont_plan("gm-test/bank.sf2", 0, 0, 0.0), RATE);
    let unlisted = factory.create(&soundfont_plan("gm-test/other.sf2", 0, 0, 0.0), RATE);

    assert!(listed.is_ok(), "{:?}", listed.err());
    assert!(unlisted
        .err()
        .unwrap_or_default()
        .contains("not in the pack manifest"));

    std::fs::write(pack.join("bank.sf2"), &bytes[..bytes.len() - 2]).expect("truncate");

    let resized = factory.create(&soundfont_plan("gm-test/bank.sf2", 0, 0, 0.0), RATE);

    assert!(resized
        .err()
        .unwrap_or_default()
        .contains("the pack manifest says"));
}

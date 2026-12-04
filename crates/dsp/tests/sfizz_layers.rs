#![cfg(feature = "sfizz")]

use std::path::Path;

use nodaw_dsp::factories::DefaultInstrumentFactory;
use nodaw_dsp::plan::Articulation;
use nodaw_dsp::sampler::sfizz::sfizz_layered_plan;
use nodaw_dsp::sampler::SfizzLayer;
use nodaw_dsp::traits::{Instrument, InstrumentFactory, SplitEvent, SplitEventKind};

const LOW_HZ: f32 = 440.0;
const HIGH_HZ: f32 = 1_320.0;
const BLOCK: usize = 4_800;

fn write_sine(path: &Path, frequency: f32) {
    let spec = hound::WavSpec {
        channels: 1,
        sample_rate: 48_000,
        bits_per_sample: 32,
        sample_format: hound::SampleFormat::Float,
    };
    let mut writer = hound::WavWriter::create(path, spec).expect("wav");

    for index in 0..96_000 {
        let value = libm::sinf(index as f32 / 48_000.0 * frequency * core::f32::consts::TAU);

        writer.write_sample(value * 0.3).expect("sample");
    }

    writer.finalize().expect("finalize");
}

fn build_pack(root: &Path) {
    let pack = root.join("pack");

    std::fs::create_dir_all(&pack).expect("pack");
    write_sine(&pack.join("low.wav"), LOW_HZ);
    write_sine(&pack.join("high.wav"), HIGH_HZ);

    for (sfz, wav) in [("sustain.sfz", "low.wav"), ("pizzicato.sfz", "high.wav")] {
        std::fs::write(
            pack.join(sfz),
            format!("<region> sample={wav} lokey=0 hikey=127 pitch_keycenter=69 pitch_keytrack=0 ampeg_attack=0 ampeg_sustain=100 ampeg_release=0.005 amp_veltrack=0\n"),
        )
        .expect("sfz");
    }

    let files: Vec<serde_json::Value> = ["low.wav", "high.wav", "sustain.sfz", "pizzicato.sfz"]
        .iter()
        .map(|name| {
            let bytes = std::fs::metadata(pack.join(name)).expect("file").len();

            serde_json::json!({ "path": name, "bytes": bytes })
        })
        .collect();

    std::fs::write(
        pack.join("pack.json"),
        serde_json::json!({ "files": files }).to_string(),
    )
    .expect("manifest");
}

fn layered(root: &Path) -> Box<dyn Instrument> {
    let plan = sfizz_layered_plan(
        "pack/sustain.sfz",
        vec![SfizzLayer {
            path: "pack/pizzicato.sfz".into(),
            gain_db: 0.0,
            reverse: None,
        }],
        0.0,
    );

    DefaultInstrumentFactory::exporting(Some(root.to_path_buf()))
        .create(&plan, 48_000.0)
        .expect("layered instrument")
}

fn note_on(id: u64, articulation: Articulation) -> SplitEventKind {
    SplitEventKind::NoteOn {
        id,
        pitch: 69,
        velocity: 100,
        articulation,
        glide: false,
    }
}

fn note_off(id: u64) -> SplitEventKind {
    SplitEventKind::NoteOff { id, pitch: 69 }
}

fn pedal(value: u8) -> SplitEventKind {
    SplitEventKind::Control {
        controller: 64,
        value,
    }
}

fn block(instrument: &mut dyn Instrument, events: &[SplitEventKind]) -> Vec<f32> {
    let events: Vec<SplitEvent> = events
        .iter()
        .map(|kind| SplitEvent {
            frame: 0,
            kind: *kind,
        })
        .collect();
    let mut output = vec![0.0f32; BLOCK * 2];

    instrument.render(&events, &mut output, 48_000.0);

    output.iter().step_by(2).copied().collect()
}

fn level(samples: &[f32], frequency: f32) -> f32 {
    let tail = &samples[samples.len() / 2..];
    let coefficient = 2.0 * libm::cosf(core::f32::consts::TAU * frequency / 48_000.0);
    let (mut previous, mut before) = (0.0f32, 0.0f32);

    for sample in tail {
        let current = sample + coefficient * previous - before;

        before = previous;
        previous = current;
    }

    (previous * previous + before * before - coefficient * previous * before).sqrt()
        / tail.len() as f32
}

#[test]
fn a_held_note_releases_in_its_own_layer_after_an_articulation_change() {
    let root = tempfile::tempdir().expect("temp");

    build_pack(root.path());

    let mut instrument = layered(root.path());
    let both = block(
        instrument.as_mut(),
        &[
            note_on(1, Articulation::Normal),
            note_on(2, Articulation::Custom(1)),
        ],
    );

    assert!(level(&both, LOW_HZ) > 0.02, "layer 0 plays the plain note");
    assert!(
        level(&both, HIGH_HZ) > 0.02,
        "layer 1 plays the custom note"
    );

    let after = block(instrument.as_mut(), &[note_off(1)]);

    assert!(level(&after, LOW_HZ) < 0.002, "note 1 released in layer 0");
    assert!(
        level(&after, HIGH_HZ) > 0.02,
        "note 2 keeps sounding in layer 1"
    );

    let silent = block(instrument.as_mut(), &[note_off(2)]);

    assert!(level(&silent, HIGH_HZ) < 0.002);
}

#[test]
fn the_sustain_pedal_holds_notes_in_every_layer_across_a_change() {
    let root = tempfile::tempdir().expect("temp");

    build_pack(root.path());

    let mut instrument = layered(root.path());

    block(
        instrument.as_mut(),
        &[pedal(127), note_on(1, Articulation::Normal)],
    );

    let held = block(
        instrument.as_mut(),
        &[
            note_off(1),
            note_on(2, Articulation::Custom(1)),
            note_off(2),
        ],
    );

    assert!(
        level(&held, LOW_HZ) > 0.02,
        "the pedal holds the released sustain note"
    );
    assert!(
        level(&held, HIGH_HZ) > 0.02,
        "the pedal holds the released pizzicato note"
    );

    let lifted = block(instrument.as_mut(), &[pedal(0)]);

    assert!(level(&lifted, LOW_HZ) < 0.002);
    assert!(level(&lifted, HIGH_HZ) < 0.002);
}

#[test]
fn a_reset_silences_every_layer_and_a_chased_note_resumes_in_its_layer() {
    let root = tempfile::tempdir().expect("temp");

    build_pack(root.path());

    let mut instrument = layered(root.path());

    block(
        instrument.as_mut(),
        &[
            note_on(1, Articulation::Normal),
            note_on(2, Articulation::Custom(1)),
        ],
    );
    instrument.reset();

    let reset = block(instrument.as_mut(), &[]);

    assert!(level(&reset, LOW_HZ) < 0.002 && level(&reset, HIGH_HZ) < 0.002);

    instrument.handle_event(note_on(2, Articulation::Custom(1)));

    let chased = block(instrument.as_mut(), &[]);

    assert!(
        level(&chased, HIGH_HZ) > 0.02,
        "the chased note plays its own layer"
    );
    assert!(level(&chased, LOW_HZ) < 0.002);
}

#[test]
fn layers_reject_paths_outside_the_content_root() {
    let root = tempfile::tempdir().expect("temp");

    build_pack(root.path());

    let plan = sfizz_layered_plan(
        "pack/sustain.sfz",
        vec![SfizzLayer {
            path: "../escape.sfz".into(),
            gain_db: 0.0,
            reverse: None,
        }],
        0.0,
    );

    assert!(
        DefaultInstrumentFactory::exporting(Some(root.path().to_path_buf()))
            .create(&plan, 48_000.0)
            .is_err()
    );
}

#[test]
fn layers_reject_an_sfz_the_pack_manifest_does_not_list() {
    let root = tempfile::tempdir().expect("temp");

    build_pack(root.path());
    std::fs::write(
        root.path().join("pack/undeclared.sfz"),
        "<region> sample=low.wav\n",
    )
    .expect("sfz");

    let plan = sfizz_layered_plan(
        "pack/sustain.sfz",
        vec![SfizzLayer {
            path: "pack/undeclared.sfz".into(),
            gain_db: 0.0,
            reverse: None,
        }],
        0.0,
    );
    let error = DefaultInstrumentFactory::exporting(Some(root.path().to_path_buf()))
        .create(&plan, 48_000.0)
        .err()
        .expect("undeclared layer refused");

    assert!(error.contains("not in the pack manifest"), "{error}");
}

#[test]
fn a_reversed_layer_plays_the_sample_backwards() {
    let root = tempfile::tempdir().expect("tempdir");
    let pack = root.path().join("pack");

    std::fs::create_dir_all(&pack).expect("pack");

    let spec = hound::WavSpec {
        channels: 1,
        sample_rate: 48_000,
        bits_per_sample: 32,
        sample_format: hound::SampleFormat::Float,
    };
    let mut writer = hound::WavWriter::create(pack.join("swell.wav"), spec).expect("wav");

    for index in 0..96_000 {
        let fade = index as f32 / 96_000.0;
        let value = libm::sinf(index as f32 / 48_000.0 * LOW_HZ * core::f32::consts::TAU);

        writer.write_sample(value * 0.3 * fade).expect("sample");
    }

    writer.finalize().expect("finalize");
    std::fs::write(
        pack.join("swell.sfz"),
        "<region> sample=swell.wav lokey=0 hikey=127 pitch_keycenter=69 pitch_keytrack=0 ampeg_attack=0 ampeg_sustain=100 ampeg_release=0.005 amp_veltrack=0\n",
    )
    .expect("sfz");

    let files: Vec<serde_json::Value> = ["swell.wav", "swell.sfz"]
        .iter()
        .map(|name| serde_json::json!({ "path": name, "bytes": std::fs::metadata(pack.join(name)).expect("file").len() }))
        .collect();

    std::fs::write(
        pack.join("pack.json"),
        serde_json::json!({ "files": files }).to_string(),
    )
    .expect("manifest");

    let plan = sfizz_layered_plan(
        "pack/swell.sfz",
        vec![SfizzLayer {
            path: "pack/swell.sfz".into(),
            gain_db: 0.0,
            reverse: Some(true),
        }],
        0.0,
    );
    let mut instrument = DefaultInstrumentFactory::exporting(Some(root.path().to_path_buf()))
        .create(&plan, 48_000.0)
        .expect("layered instrument");
    let forwards = block(instrument.as_mut(), &[note_on(1, Articulation::Custom(0))]);

    instrument.reset();

    let backwards = block(instrument.as_mut(), &[note_on(2, Articulation::Custom(1))]);

    assert!(level(&backwards, LOW_HZ) > level(&forwards, LOW_HZ) * 5.0);
}

#[test]
fn a_reversed_note_ends_its_sample_where_the_note_ends() {
    let root = tempfile::tempdir().expect("tempdir");
    let pack = root.path().join("pack");

    std::fs::create_dir_all(&pack).expect("pack");

    let spec = hound::WavSpec {
        channels: 1,
        sample_rate: 48_000,
        bits_per_sample: 32,
        sample_format: hound::SampleFormat::Float,
    };
    let mut writer = hound::WavWriter::create(pack.join("hit.wav"), spec).expect("wav");

    for index in 0..48_000 {
        let level = if index < 480 { 0.8 } else { 0.01 };
        let value = libm::sinf(index as f32 / 48_000.0 * LOW_HZ * core::f32::consts::TAU);

        writer.write_sample(value * level).expect("sample");
    }

    writer.finalize().expect("finalize");
    std::fs::write(
        pack.join("hit.sfz"),
        "<region> sample=hit.wav lokey=0 hikey=127 pitch_keycenter=69 pitch_keytrack=0 ampeg_attack=0 ampeg_sustain=100 ampeg_release=0.005 amp_veltrack=0\n",
    )
    .expect("sfz");

    let files: Vec<serde_json::Value> = ["hit.wav", "hit.sfz"]
        .iter()
        .map(|name| serde_json::json!({ "path": name, "bytes": std::fs::metadata(pack.join(name)).expect("file").len() }))
        .collect();

    std::fs::write(
        pack.join("pack.json"),
        serde_json::json!({ "files": files }).to_string(),
    )
    .expect("manifest");

    let plan = sfizz_layered_plan(
        "pack/hit.sfz",
        vec![SfizzLayer {
            path: "pack/hit.sfz".into(),
            gain_db: 0.0,
            reverse: Some(true),
        }],
        0.0,
    );
    let mut instrument = DefaultInstrumentFactory::exporting(Some(root.path().to_path_buf()))
        .create(&plan, 48_000.0)
        .expect("layered instrument");

    for align_frames in [24_000u32, 72_000] {
        instrument.reset();

        let mut rendered = block(
            instrument.as_mut(),
            &[note_on(
                u64::from(align_frames),
                Articulation::Reversed {
                    layer: 1,
                    align_frames,
                },
            )],
        );

        while rendered.len() < 96_000 {
            rendered.extend(block(instrument.as_mut(), &[]));
        }

        let loudest = rendered
            .iter()
            .enumerate()
            .max_by(|left, right| left.1.abs().total_cmp(&right.1.abs()))
            .map(|(frame, _)| frame)
            .expect("rendered");
        let align = align_frames as usize;

        assert!(
            (align - 600..=align).contains(&loudest),
            "the attack sounds at {loudest}, the note ends at {align}"
        );
    }
}

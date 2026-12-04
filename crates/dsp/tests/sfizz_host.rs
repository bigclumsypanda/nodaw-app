use std::path::Path;
use std::sync::Arc;

use nodaw_dsp::engine::{Engine, OutputMode};
use nodaw_dsp::factories::DefaultInstrumentFactory;
use nodaw_dsp::plan::*;
use nodaw_dsp::sampler::sfizz::sfizz_plan;
use nodaw_dsp::traits::EngineFactories;

fn write_wav(path: &Path, frequency: f32, amplitude: f32, frames: usize) {
    let spec = hound::WavSpec {
        channels: 1,
        sample_rate: 48_000,
        bits_per_sample: 32,
        sample_format: hound::SampleFormat::Float,
    };
    let mut writer = hound::WavWriter::create(path, spec).expect("wav");

    for index in 0..frames {
        let value =
            libm::sinf(index as f32 / 48_000.0 * frequency * core::f32::consts::TAU) * amplitude;

        writer.write_sample(value).expect("sample");
    }

    writer.finalize().expect("finalize");
}

fn write_manifest(pack: &Path, files: &[&str]) {
    let entries: Vec<serde_json::Value> = files
        .iter()
        .map(|name| {
            let bytes = std::fs::metadata(pack.join(name)).expect("file").len();

            serde_json::json!({ "path": name, "bytes": bytes })
        })
        .collect();

    std::fs::write(
        pack.join("pack.json"),
        serde_json::json!({ "files": entries }).to_string(),
    )
    .expect("manifest");
}

fn build_fixture(root: &Path) {
    let pack = root.join("pack");

    std::fs::create_dir_all(&pack).expect("pack");
    write_wav(&pack.join("soft.wav"), 660.0, 0.4, 24_000);
    write_wav(&pack.join("hard.wav"), 660.0, 0.9, 24_000);
    write_wav(&pack.join("rr1.wav"), 880.0, 0.8, 24_000);
    write_wav(&pack.join("rr2.wav"), 880.0, 0.2, 24_000);

    let sfz = r#"
<region> sample=soft.wav key=60 lovel=1 hivel=63 ampeg_attack=0.001 ampeg_decay=0.05 ampeg_sustain=0 ampeg_release=0.05
<region> sample=hard.wav key=60 lovel=64 hivel=127 ampeg_attack=0.001 ampeg_decay=0.05 ampeg_sustain=0 ampeg_release=0.05
<region> sample=rr1.wav key=62 seq_length=2 seq_position=1 ampeg_attack=0.001 ampeg_decay=0.05 ampeg_sustain=0 ampeg_release=0.05
<region> sample=rr2.wav key=62 seq_length=2 seq_position=2 ampeg_attack=0.001 ampeg_decay=0.05 ampeg_sustain=0 ampeg_release=0.05
"#;

    std::fs::write(pack.join("kit.sfz"), sfz).expect("sfz");
    write_manifest(
        &pack,
        &["soft.wav", "hard.wav", "rr1.wav", "rr2.wav", "kit.sfz"],
    );
}

fn plan_for(path: &str, events: Vec<PlanEvent>) -> RenderPlan {
    RenderPlan {
        version: PLAN_VERSION,
        engine: "test".into(),
        gen: 1,
        sample_rate: INTERNAL_SAMPLE_RATE,
        duration_frames: INTERNAL_SAMPLE_RATE as u64 * 4,
        tempo_map: TempoMap {
            bpm: 120.0,
            changes: Vec::new(),
            meters: None,
        },
        tracks: vec![TrackPlan {
            id: "sfizz".into(),
            instrument: sfizz_plan(path, 0.0),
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
        events,
        automation: Vec::new(),
        dependencies: Vec::new(),
        hash: "sfizz-test".into(),
    }
}

fn render(root: &Path, plan: &RenderPlan, frames: usize) -> Vec<f32> {
    let factories = EngineFactories {
        instruments: Arc::new(DefaultInstrumentFactory::new(Some(root.to_path_buf()))),
        effects: EngineFactories::default().effects,
    };
    let mut engine = Engine::with_factories(plan, OutputMode::Export, factories).expect("plan");
    let mut output = vec![0.0f32; frames * 2];
    engine.process(&mut output);

    output
}

fn peak(samples: &[f32]) -> f32 {
    samples
        .iter()
        .fold(0.0f32, |peak, sample| peak.max(sample.abs()))
}

fn note_on(frame: u64, id: u64, pitch: u8, velocity: u8) -> PlanEvent {
    PlanEvent {
        frame,
        kind: PlanEventKind::NoteOn {
            track: "sfizz".into(),
            id,
            pitch,
            velocity,
            articulation: None,
            glide: false,
        },
    }
}

fn note_off(frame: u64, id: u64, pitch: u8) -> PlanEvent {
    PlanEvent {
        frame,
        kind: PlanEventKind::NoteOff {
            track: "sfizz".into(),
            id,
            pitch,
        },
    }
}

#[cfg(feature = "sfizz")]
#[test]
fn sfizz_preserves_stereo_samples_and_event_offsets() {
    use nodaw_dsp::traits::{InstrumentFactory, SplitEvent, SplitEventKind};

    let root = tempfile::tempdir().expect("temp");
    let pack = root.path().join("pack");

    std::fs::create_dir_all(&pack).expect("pack");

    let spec = hound::WavSpec {
        channels: 2,
        sample_rate: 48_000,
        bits_per_sample: 32,
        sample_format: hound::SampleFormat::Float,
    };
    let mut writer = hound::WavWriter::create(pack.join("stereo.wav"), spec).expect("wav");

    for frame in 0..9_600 {
        for frequency in [600.0, 1_200.0] {
            let sample = libm::sinf(frame as f32 / 48_000.0 * frequency * core::f32::consts::TAU);

            writer.write_sample(sample * 0.2).expect("sample");
        }
    }

    writer.finalize().expect("finalize");
    std::fs::write(
        pack.join("stereo.sfz"),
        "<region> sample=stereo.wav key=60 ampeg_attack=0 ampeg_sustain=100 amp_veltrack=0\n",
    )
    .expect("sfz");
    write_manifest(&pack, &["stereo.wav", "stereo.sfz"]);

    let factory = DefaultInstrumentFactory::exporting(Some(root.path().to_path_buf()));
    let mut instrument = factory
        .create(&sfizz_plan("pack/stereo.sfz", 0.0), 48_000.0)
        .expect("instrument");
    let event = SplitEvent {
        frame: 73,
        kind: SplitEventKind::NoteOn {
            id: 1,
            pitch: 60,
            velocity: 100,
            articulation: nodaw_dsp::plan::Articulation::Normal,
            glide: false,
        },
    };
    let mut output = vec![f32::NAN; 4_800 * 2];
    let mut offset = 0;

    for frames in [256, 1_024, 127, 1, 63].into_iter().cycle() {
        let frames = frames.min(4_800 - offset);
        let events = if offset == 0 {
            std::slice::from_ref(&event)
        } else {
            &[]
        };

        instrument.render(
            events,
            &mut output[offset * 2..(offset + frames) * 2],
            48_000.0,
        );
        offset += frames;

        if offset == 4_800 {
            break;
        }
    }

    assert!(
        output.iter().all(|sample| sample.is_finite()),
        "every output sample must be written"
    );
    assert!(
        output[..73 * 2].iter().all(|sample| *sample == 0.0),
        "note started before its offset"
    );

    for (channel, frequency) in [600.0, 1_200.0].into_iter().enumerate() {
        let mut sine_dot = 0.0;
        let mut cosine_dot = 0.0;
        let mut expected_energy = 0.0;
        let mut actual_energy = 0.0;

        for frame in 800..4_800 {
            let phase = (frame - 73) as f32 / 48_000.0 * frequency * core::f32::consts::TAU;
            let expected = libm::sinf(phase);
            let actual = output[frame * 2 + channel];

            sine_dot += actual * expected;
            cosine_dot += actual * libm::cosf(phase);
            expected_energy += expected * expected;
            actual_energy += actual * actual;
        }

        let correlation = libm::sqrtf(
            (sine_dot * sine_dot + cosine_dot * cosine_dot) / (expected_energy * actual_energy),
        );

        assert!(
            correlation > 0.999,
            "channel {channel} sample waveform is corrupted: correlation {correlation}"
        );
    }
}

#[cfg(feature = "sfizz")]
#[test]
fn sfizz_host_plays_velocity_layers_and_round_robin() {
    let root = tempfile::tempdir().expect("temp");
    build_fixture(root.path());

    let quiet = render(
        root.path(),
        &plan_for("pack/kit.sfz", vec![note_on(0, 1, 60, 30)]),
        24_000,
    );
    let loud = render(
        root.path(),
        &plan_for("pack/kit.sfz", vec![note_on(0, 1, 60, 110)]),
        24_000,
    );

    assert!(
        peak(&quiet) > 0.001,
        "sfizz rendered silence: quiet {} loud {}",
        peak(&quiet),
        peak(&loud)
    );
    assert!(
        peak(&loud) > peak(&quiet) * 5.0,
        "sfizz velocity layers are not distinct: {} vs {}",
        peak(&quiet),
        peak(&loud)
    );

    let rr = render(
        root.path(),
        &plan_for(
            "pack/kit.sfz",
            vec![
                note_on(0, 1, 62, 100),
                note_off(9_600, 1, 62),
                note_on(12_000, 2, 62, 100),
                note_off(21_600, 2, 62),
            ],
        ),
        48_000,
    );
    let first = peak(&rr[..19_200]);
    let second = peak(&rr[24_000..43_200]);

    assert!(
        first > second * 2.0,
        "sfizz round robin did not alternate: {first} vs {second}"
    );
}

#[cfg(feature = "sfizz")]
#[test]
fn sfizz_host_rejects_paths_outside_the_content_root() {
    let root = tempfile::tempdir().expect("temp");
    build_fixture(root.path());

    let plan = plan_for("../outside.sfz", vec![note_on(0, 1, 60, 100)]);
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
        panic!("traversal must be rejected");
    };

    assert!(error.to_string().contains(".."), "{error}");
}

#[cfg(feature = "sfizz")]
#[test]
fn sfizz_host_rejects_hostile_sfz_references() {
    use nodaw_dsp::traits::InstrumentFactory;

    let root = tempfile::tempdir().expect("temp");
    let pack = root.path().join("pack");
    let outside = root.path().join("outside");

    std::fs::create_dir_all(&pack).expect("pack");
    std::fs::create_dir_all(&outside).expect("outside");
    write_wav(&pack.join("in-pack.wav"), 660.0, 0.5, 4_800);
    write_wav(&outside.join("canary.wav"), 440.0, 0.5, 4_800);

    let factory = DefaultInstrumentFactory::new(Some(root.path().to_path_buf()));
    let attempt = |sfz: &str| {
        std::fs::write(pack.join("evil.sfz"), sfz).expect("sfz");
        write_manifest(&pack, &["in-pack.wav", "evil.sfz"]);

        factory.create(&sfizz_plan("pack/evil.sfz", 0.0), 48_000.0)
    };

    for line in [
        "<region> sample=../../outside/canary.wav\n",
        "<region> sample=/tmp/outside/canary.wav\n",
        "<region> sample=..\\..\\outside\\canary.wav\n",
        "<region> sample=./../../outside/canary.wav\n",
        "<control> default_path=../../outside/\n<region> sample=canary.wav\n",
        "#include \"../../outside/inc.sfz\"\n",
        "<region> sample=/dev/zero\n",
    ] {
        assert!(
            attempt(line).is_err(),
            "hostile SFZ must be rejected: {line}"
        );
    }

    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(outside.join("canary.wav"), pack.join("link.wav"))
            .expect("symlink");

        assert!(
            attempt("<region> sample=link.wav\n").is_err(),
            "symlinked sample"
        );

        let fifo = pack.join("fifo.wav");

        if std::process::Command::new("mkfifo")
            .arg(&fifo)
            .status()
            .map(|status| status.success())
            .unwrap_or(false)
        {
            assert!(
                attempt("<region> sample=fifo.wav\n").is_err(),
                "FIFO sample"
            );
        }
    }

    assert!(
        attempt("<region> sample=in-pack.wav key=60 ampeg_attack=0.001 ampeg_decay=0.05 ampeg_sustain=0 ampeg_release=0.05\n").is_ok(),
        "valid pack must load"
    );
}

#[cfg(feature = "sfizz")]
#[test]
fn note_polyphony_zero_lets_a_mute_group_region_share_the_group() {
    let root = tempfile::tempdir().expect("temp");
    let pack = root.path().join("pack");
    let hit = r#"
<master> note_polyphony=0 loop_mode=one_shot
<group> group=22 off_by=21
<region> sample=hit.wav key=42
"#;
    let muted = format!("{hit}<group> group=22 off_by=21 end=-1\n<region> sample=hit.wav key=42\n");

    std::fs::create_dir_all(&pack).expect("pack");
    write_wav(&pack.join("hit.wav"), 660.0, 0.8, 24_000);
    std::fs::write(pack.join("hit.sfz"), hit).expect("sfz");
    std::fs::write(pack.join("muted.sfz"), muted).expect("sfz");
    write_manifest(&pack, &["hit.wav", "hit.sfz", "muted.sfz"]);

    let level = |sfz: &str| {
        peak(&render(
            root.path(),
            &plan_for(&format!("pack/{sfz}"), vec![note_on(0, 1, 42, 100)]),
            12_000,
        ))
    };
    let alone = level("hit.sfz");
    let with_mute_group = level("muted.sfz");

    assert!(alone > 0.01, "the reference hit is silent");
    assert!(
        with_mute_group > alone * 0.9,
        "the mute-group region stole the hit: {with_mute_group} vs {alone}"
    );
}

#[cfg(feature = "sfizz")]
#[test]
fn removed_keyswitch_regions_leave_the_keyswitch_lists() {
    let root = tempfile::tempdir().expect("temp");
    let pack = root.path().join("pack");
    let mut sfz = String::from("<global> sw_lokey=24 sw_hikey=25 sw_default=24\n<group> sw_last=24\n<region> sample=tone.wav key=60\n<group> sw_last=25\n");

    for key in 40..100 {
        sfz.push_str(&format!("<region> sample=empty.wav key={key}\n"));
    }

    sfz.push_str("<region> sample=tone.wav key=60\n");
    std::fs::create_dir_all(&pack).expect("pack");
    write_wav(&pack.join("tone.wav"), 440.0, 0.8, 24_000);
    write_wav(&pack.join("empty.wav"), 440.0, 0.8, 0);
    std::fs::write(pack.join("keys.sfz"), sfz).expect("sfz");
    write_manifest(&pack, &["tone.wav", "empty.wav", "keys.sfz"]);

    let events = vec![
        note_on(0, 1, 25, 100),
        note_off(10, 1, 25),
        note_on(100, 2, 60, 100),
        note_off(6_000, 2, 60),
        note_on(7_000, 3, 24, 100),
        note_off(7_010, 3, 24),
        note_on(7_100, 4, 60, 100),
    ];
    let output = render(root.path(), &plan_for("pack/keys.sfz", events), 12_000);

    assert!(output.iter().all(|sample| sample.is_finite()));
    assert!(peak(&output) > 0.01, "the keyswitched region is silent");
}

#[cfg(feature = "sfizz")]
#[test]
fn parallel_loads_share_the_envelope_shapes() {
    let root = tempfile::tempdir().expect("temp");
    let pack = root.path().join("pack");

    std::fs::create_dir_all(&pack).expect("pack");
    write_wav(&pack.join("tone.wav"), 440.0, 0.5, 4_800);

    let mut files = vec!["tone.wav".to_owned()];

    for index in 0..8 {
        let shape = 0.5 + index as f32 * 0.37;
        let sfz = format!("<region> sample=tone.wav key=60 eg01_time1=0.01 eg01_level1=1 eg01_shape1={shape} eg01_time2=0.1 eg01_level2=0 eg01_shape2=-{shape} eg01_amplitude=100\n");
        let name = format!("shapes{index}.sfz");

        std::fs::write(pack.join(&name), sfz).expect("sfz");
        files.push(name);
    }

    let names: Vec<&str> = files.iter().map(String::as_str).collect();

    write_manifest(&pack, &names);

    std::thread::scope(|scope| {
        for index in 0..8 {
            let root = root.path();

            scope.spawn(move || {
                for _ in 0..12 {
                    let output = render(
                        root,
                        &plan_for(
                            &format!("pack/shapes{index}.sfz"),
                            vec![note_on(0, 1, 60, 100)],
                        ),
                        2_400,
                    );

                    assert!(output.iter().all(|sample| sample.is_finite()));
                }
            });
        }
    });
}

// Relies on nextest's fresh process per test, so these loads are the first to build sfizz's shared silence wavetable.
#[cfg(feature = "sfizz")]
#[test]
fn parallel_loads_of_oscillator_regions() {
    let root = tempfile::tempdir().expect("temp");
    let pack = root.path().join("pack");

    std::fs::create_dir_all(&pack).expect("pack");
    std::fs::write(
        pack.join("sine.sfz"),
        "<region> sample=*sine key=60 ampeg_release=0.01\n",
    )
    .expect("sfz");
    write_manifest(&pack, &["sine.sfz"]);

    let start = std::sync::Barrier::new(8);

    std::thread::scope(|scope| {
        for _ in 0..8 {
            let root = root.path();
            let start = &start;

            scope.spawn(move || {
                start.wait();

                for _ in 0..6 {
                    let output = render(
                        root,
                        &plan_for("pack/sine.sfz", vec![note_on(0, 1, 60, 100)]),
                        2_400,
                    );

                    assert!(peak(&output) > 0.01, "the oscillator region is silent");
                }
            });
        }
    });
}

fn expression(frame: u64, value: u8) -> PlanEvent {
    PlanEvent {
        frame,
        kind: PlanEventKind::Control {
            track: "sfizz".into(),
            controller: 11,
            value,
        },
    }
}

#[cfg(feature = "sfizz")]
#[test]
fn expression_is_applied_once() {
    let root = tempfile::tempdir().expect("temp");
    let pack = root.path().join("pack");

    std::fs::create_dir_all(&pack).expect("pack");
    write_wav(&pack.join("tone.wav"), 440.0, 0.8, 96_000);
    std::fs::write(pack.join("plain.sfz"), "<region> sample=tone.wav key=60\n").expect("sfz");
    std::fs::write(
        pack.join("mapped.sfz"),
        "<region> sample=tone.wav key=60 pan_oncc11=0\n",
    )
    .expect("sfz");
    write_manifest(&pack, &["tone.wav", "plain.sfz", "mapped.sfz"]);

    let level = |sfz: &str, value: u8| {
        let output = render(
            root.path(),
            &plan_for(
                &format!("pack/{sfz}"),
                vec![expression(0, value), note_on(10, 1, 60, 100)],
            ),
            24_000,
        );

        // Inside the sample's preloaded head, so a busy loader thread cannot change the measurement.
        peak(&output[2_000 * 2..8_000 * 2])
    };
    let plain = level("plain.sfz", 64) / level("plain.sfz", 127);
    let mapped = level("mapped.sfz", 64) / level("mapped.sfz", 127);

    assert!(
        (plain - (64.0f32 / 127.0).powi(2)).abs() < 0.03,
        "default expression on the MIDI curve: {plain}"
    );
    assert!(
        (mapped - 1.0).abs() < 0.02,
        "an SFZ that reads CC11 keeps its level: {mapped}"
    );
}

#[cfg(feature = "sfizz")]
#[test]
fn random_regions_render_the_same_beside_other_synths_and_on_any_thread() {
    const BLOCK: usize = 480;
    const FRAMES: usize = 28_800;

    let root = tempfile::tempdir().expect("temp");
    let pack = root.path().join("pack");

    std::fs::create_dir_all(&pack).expect("pack");
    std::fs::write(
        pack.join("random.sfz"),
        "<region> sample=*sine key=60 pitch_random=1200 ampeg_release=0.01\n",
    )
    .expect("sfz");
    write_manifest(&pack, &["random.sfz"]);

    let notes = (0..12)
        .flat_map(|index| {
            [
                note_on(index * 2_400, index + 1, 60, 100),
                note_off(index * 2_400 + 2_000, index + 1, 60),
            ]
        })
        .collect();
    let plan = plan_for("pack/random.sfz", notes);
    let engine = || {
        let factories = EngineFactories {
            instruments: Arc::new(DefaultInstrumentFactory::new(Some(
                root.path().to_path_buf(),
            ))),
            effects: EngineFactories::default().effects,
        };

        Engine::with_factories(&plan, OutputMode::Export, factories).expect("plan")
    };
    let alone = render(root.path(), &plan, FRAMES);

    let mut first = engine();
    let mut second = engine();
    let mut interleaved = vec![0.0f32; FRAMES * 2];
    let mut other = vec![0.0f32; BLOCK * 2];

    for block in interleaved.chunks_mut(BLOCK * 2) {
        first.process(block);
        second.process(&mut other);
    }

    let elsewhere = std::thread::scope(|scope| {
        scope
            .spawn(|| render(root.path(), &plan, FRAMES))
            .join()
            .expect("thread")
    });

    assert!(peak(&alone) > 0.01, "the random region is silent");
    assert!(
        alone == interleaved,
        "another synth moved this synth's random stream"
    );
    assert!(
        alone == elsewhere,
        "the thread changed this synth's random stream"
    );
}

#[test]
fn a_seek_back_replays_the_same_random_round_robins() {
    const FRAMES: usize = 14_400;

    let root = tempfile::tempdir().expect("temp");
    let pack = root.path().join("pack");

    std::fs::create_dir_all(&pack).expect("pack");
    std::fs::write(
        pack.join("random.sfz"),
        "<region> sample=*sine key=60 pitch_random=1200 ampeg_release=0.01\n",
    )
    .expect("sfz");
    write_manifest(&pack, &["random.sfz"]);

    let notes = (0..6)
        .flat_map(|index| {
            [
                note_on(index * 2_400, index + 1, 60, 100),
                note_off(index * 2_400 + 2_000, index + 1, 60),
            ]
        })
        .collect();
    let plan = plan_for("pack/random.sfz", notes);
    let factories = EngineFactories {
        instruments: Arc::new(DefaultInstrumentFactory::new(Some(
            root.path().to_path_buf(),
        ))),
        effects: EngineFactories::default().effects,
    };
    let mut engine = Engine::with_factories(&plan, OutputMode::Export, factories).expect("plan");
    let mut first = vec![0.0f32; FRAMES * 2];
    let mut again = vec![0.0f32; FRAMES * 2];

    engine.process(&mut first);
    engine.seek(0);
    engine.process(&mut again);

    assert!(peak(&first) > 0.01, "the random region is silent");
    assert!(first == again, "a seek back drew other random notes");
}

#[cfg(feature = "sfizz")]
#[test]
fn per_voice_modulation_blocks_share_one_set_of_slots() {
    use nodaw_dsp::sampler::sfizz::SfizzInstrument;

    let root = tempfile::tempdir().expect("temp");
    let pack = root.path().join("pack");
    let regions: String = (0..128)
        .flat_map(|key| {
            [(1, 63), (64, 127)].map(|(low, high)| {
                format!("<region> sample=tone.wav key={key} lovel={low} hivel={high} ampeg_release=0.1\n")
            })
        })
        .collect();

    std::fs::create_dir_all(&pack).expect("pack");
    write_wav(&pack.join("tone.wav"), 440.0, 0.5, 4_800);
    std::fs::write(pack.join("wide.sfz"), &regions).expect("sfz");
    write_manifest(&pack, &["tone.wav", "wide.sfz"]);

    let synth = SfizzInstrument::load(&pack.join("wide.sfz"), root.path(), 48_000.0).expect("load");
    let per_region = synth.buffer_bytes() / synth.region_count();

    assert_eq!(synth.region_count(), 256);
    assert!(
        per_region < 4 * 1024,
        "{per_region} bytes of blocks per region: per-voice modulation owns blocks again"
    );
}

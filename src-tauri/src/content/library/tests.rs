use std::path::Path;

use nodaw_dsp::sampler::sfizz::SfizzInstrument;
use nodaw_dsp::sampler::SamplerMode;

use super::import::import;
use super::relocate::relocate;
use crate::content::ContentStore;

fn sine(path: &Path, frequency: f32) {
    let spec = hound::WavSpec {
        channels: 1,
        sample_rate: 48_000,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };

    std::fs::create_dir_all(path.parent().unwrap()).unwrap();

    let mut writer = hound::WavWriter::create(path, spec).unwrap();

    for index in 0..24_000 {
        let phase = index as f32 * frequency / 48_000.0 * std::f32::consts::TAU;

        writer
            .write_sample((phase.sin() * 12_000.0) as i16)
            .unwrap();
    }

    writer.finalize().unwrap();
}

fn library(root: &Path) -> std::path::PathBuf {
    let library = root.join("My Library");

    sine(&library.join("Samples/Piano C4.wav"), 261.6);
    sine(&library.join("Strings/Samples/stacc.wav"), 261.6);
    sine(&library.join("Strings/Samples/long.wav"), 261.6);
    sine(&library.join("Felt/C3.wav"), 261.6);
    std::fs::create_dir_all(library.join("Programs")).unwrap();
    std::fs::write(
        library.join("Programs/Soft Piano.sfz"),
        "<control> default_path=../Samples/\n<region> lokey=48 hikey=72 pitch_keycenter=60 sample=Piano C4.wav\n",
    )
    .unwrap();
    std::fs::write(
        library.join("Strings/Violins.dspreset"),
        r#"<DecentSampler><groups>
<group name="Sustain" tags="long"><sample path="Samples/long.wav" rootNote="60" loNote="48" hiNote="72"/></group>
<group name="Staccato" tags="stacc" enabled="false"><sample path="Samples/stacc.wav" rootNote="60" loNote="48" hiNote="72"/></group>
</groups><midi>
<note note="24"><binding level="group" groupIndex="0" parameter="ENABLED" translation="fixed_value" translationValue="true"/><binding level="group" groupIndex="1" parameter="ENABLED" translation="fixed_value" translationValue="false"/></note>
<note note="25"><binding level="group" groupIndex="0" parameter="ENABLED" translation="fixed_value" translationValue="false"/><binding level="group" groupIndex="1" parameter="ENABLED" translation="fixed_value" translationValue="true"/></note>
</midi></DecentSampler>"#,
    )
    .unwrap();
    std::fs::write(
        library.join("Felt/multisample.xml"),
        r#"<multisample name="Felt Keys"><category>Piano</category><sample file="C3.wav"><key root="60" low="48" high="72"/></sample></multisample>"#,
    )
    .unwrap();

    library
}

#[test]
fn a_library_folder_becomes_a_user_pack_that_plays_in_place() {
    let root = tempfile::tempdir().unwrap();
    let content = root.path().join("content");
    let library = library(root.path());
    let imported = import(&content, &library, &library, &|_, _| {}).unwrap();
    let store = ContentStore::new(content.clone());
    let pack = store.summary(&imported.id).unwrap();

    assert_eq!(imported.id, "user-my-library");
    assert_eq!(pack.error, None, "{:?}", imported.notes);
    assert_eq!(pack.origin.as_deref(), Some("user"));
    assert!(!pack.library.as_ref().unwrap().missing);

    let ids: Vec<&str> = pack
        .instruments
        .iter()
        .map(|instrument| instrument.id.as_str())
        .collect();

    assert_eq!(
        ids,
        vec![
            "user-my-library/felt-keys",
            "user-my-library/soft-piano",
            "user-my-library/violins"
        ]
    );

    let violins = &pack.instruments[2];
    let articulations = violins.articulations.as_ref().unwrap();

    assert_eq!(
        articulations.keys().collect::<Vec<_>>(),
        vec!["staccato", "sustain"]
    );
    assert_eq!(violins.default_articulation.as_deref(), Some("sustain"));
    assert_eq!(pack.instruments[1].roles, vec!["keys"]);
    assert_eq!(pack.instruments[1].playable_range, Some([48, 72]));

    for instrument in &pack.instruments {
        assert!(
            (instrument.gain_db - pack.instruments[0].gain_db).abs() < 0.2
                && instrument.gain_db > 12.0,
            "{}: {}",
            instrument.id,
            instrument.gain_db
        );
    }

    let voice = SfizzInstrument::load_with_mode(
        &content.join(&imported.id).join(&pack.instruments[1].path),
        &content,
        48_000.0,
        SamplerMode::Export,
        0.0,
    )
    .unwrap();

    assert_eq!(voice.region_count(), 1);
    assert!(store.verify(&imported.id).unwrap().valid);

    assert_eq!(
        import(&content, &library, &library, &|_, _| {}).unwrap().id,
        imported.id
    );

    let moved = root.path().join("Moved Library");

    std::fs::rename(&library, &moved).unwrap();
    assert!(
        store
            .summary(&imported.id)
            .unwrap()
            .library
            .unwrap()
            .missing
    );
    assert!(!store.verify(&imported.id).unwrap().valid);
    assert!(SfizzInstrument::load_with_mode(
        &content.join(&imported.id).join(&pack.instruments[1].path),
        &content,
        48_000.0,
        SamplerMode::Export,
        0.0
    )
    .is_err());
    assert!(relocate(&content.join(&imported.id), root.path()).is_err());
    relocate(&content.join(&imported.id), &moved).unwrap();

    let located = store.summary(&imported.id).unwrap();

    assert_eq!(
        import(&content, &moved, &moved, &|_, _| {}).unwrap().id,
        imported.id
    );

    assert!(!located.library.unwrap().missing);
    assert_eq!(located.hash, pack.hash);
}

#[test]
fn a_cancelled_import_leaves_nothing_behind() {
    let root = tempfile::tempdir().unwrap();
    let content = root.path().join("content");
    let library = library(root.path());
    let error = import(&content, &library, &library, &|_, _| {
        super::import::cancel_import()
    })
    .unwrap_err();
    let left: Vec<_> = std::fs::read_dir(&content)
        .unwrap()
        .flatten()
        .map(|entry| entry.file_name())
        .collect();

    assert_eq!(error, super::import::CANCELLED_MESSAGE);
    assert!(left.is_empty(), "{left:?}");

    assert!(import(&content, &library, &library, &|_, _| {}).is_ok());
}

#[test]
fn a_bounded_import_never_widens_past_its_folder() {
    let root = tempfile::tempdir().unwrap();
    let content = root.path().join("content");
    let library = library(root.path());
    let preset = library.join("Programs/Soft Piano.sfz");
    let within = |boundary: &Path| import(&content, &preset, boundary, &|_, _| {});

    let refused = within(&library.join("Programs")).unwrap_err();

    assert!(
        refused.contains("nothing in it could be played"),
        "{refused}"
    );
    assert!(within(&library).is_ok());
    assert!(within(&library.join("Felt")).is_err());

    let programs = library.join("Programs");
    let refused = import(&content, &programs, &programs, &|_, _| {}).unwrap_err();

    assert!(refused.contains("add that folder"), "{refused}");
    assert!(
        refused.contains(&*dunce::canonicalize(&library).unwrap().to_string_lossy()),
        "{refused}"
    );
}

#[test]
#[ignore = "reads a library named by NODAW_LIBRARY_SMOKE"]
fn a_real_library_imports() {
    let Some(source) = std::env::var_os("NODAW_LIBRARY_SMOKE") else {
        return;
    };
    let temporary = tempfile::tempdir().unwrap();
    let content = std::env::var_os("NODAW_LIBRARY_SMOKE_CONTENT")
        .map_or_else(|| temporary.path().to_path_buf(), std::path::PathBuf::from);
    let source = Path::new(&source);
    let boundary = if source.is_dir() {
        source
    } else {
        source.parent().unwrap()
    };
    let imported = import(&content, source, boundary, &|_, _| {}).unwrap();
    let pack = ContentStore::new(content).summary(&imported.id).unwrap();

    for instrument in &pack.instruments {
        eprintln!(
            "{} {:?} gain {} range {:?} articulations {:?}",
            instrument.id,
            instrument.roles,
            instrument.gain_db,
            instrument.playable_range,
            instrument
                .articulations
                .as_ref()
                .map(|map| map.keys().cloned().collect::<Vec<_>>())
        );
    }

    eprintln!(
        "notes: {:#?}\nwarnings: {:#?}",
        imported.notes, pack.warnings
    );
    assert!(!pack.instruments.is_empty());
}

#[test]
fn keyswitches_key_offsets_legacy_text_and_drumgizmo_kits_import() {
    let root = tempfile::tempdir().unwrap();
    let content = root.path().join("content");
    let library = root.path().join("Legacy Library");

    for name in ["sus", "pm", "low"] {
        sine(&library.join(format!("Samples/{name}.wav")), 220.0);
    }

    sine(&library.join("Samples/ピアノ.wav"), 261.6);
    std::fs::write(
        library.join("Guitar.sfz"),
        "<global> sw_lokey=24 sw_hikey=25 sw_default=24\n<group> sw_last=24 sw_label=Sustain\n<region> lokey=40 hikey=64 pitch_keycenter=52 sample=Samples/sus.wav\n<group> sw_last=25 sw_label=Palm Mute\n<region> lokey=40 hikey=76 pitch_keycenter=52 sample=Samples/pm.wav\n",
    )
    .unwrap();
    std::fs::write(
        library.join("Bass.sfz"),
        "<control> octave_offset=-1\n<region> lokey=40 hikey=67 pitch_keycenter=52 sample=Samples/low.wav\n",
    )
    .unwrap();

    let mut japanese = b"<region> lokey=48 hikey=72 pitch_keycenter=60 sample=Samples\x5c".to_vec();

    japanese.extend([0x83, 0x73, 0x83, 0x41, 0x83, 0x6d]);
    japanese.extend(b".wav\n");
    std::fs::write(library.join("Piano JA.sfz"), japanese).unwrap();

    let imported = import(&content, &library, &library, &|_, _| {}).unwrap();
    let pack = ContentStore::new(content.clone())
        .summary(&imported.id)
        .unwrap();
    let by_name = |name: &str| {
        pack.instruments
            .iter()
            .find(|instrument| instrument.name == name)
            .unwrap_or_else(|| {
                panic!(
                    "no {name} among {:?}; notes {:?}",
                    pack.instruments
                        .iter()
                        .map(|instrument| &instrument.name)
                        .collect::<Vec<_>>(),
                    imported.notes
                )
            })
    };
    let guitar = by_name("Guitar");

    assert_eq!(pack.error, None, "{:?}", imported.notes);
    assert_eq!(
        guitar
            .articulations
            .as_ref()
            .unwrap()
            .keys()
            .collect::<Vec<_>>(),
        vec!["palm-mute", "sustain"]
    );
    assert_eq!(guitar.default_articulation.as_deref(), Some("sustain"));
    assert_eq!(guitar.playable_range, Some([40, 76]));

    let palm_mute = &guitar.articulations.as_ref().unwrap()["palm-mute"];
    let layer = std::fs::read_to_string(
        content
            .join(&imported.id)
            .join(palm_mute.path.as_ref().unwrap()),
    )
    .unwrap();

    assert!(
        layer.contains("pm.wav") && !layer.contains("sus.wav") && !layer.contains("sw_"),
        "{layer}"
    );
    assert_eq!(by_name("Bass").playable_range, Some([28, 55]));
    assert_eq!(by_name("Piano JA").playable_range, Some([48, 72]));
    assert!(
        imported.notes.iter().any(|note| note.contains("Shift_JIS")),
        "{:?}",
        imported.notes
    );
    assert_eq!(
        super::library_path::resolve("", "Samples¥a.wav").unwrap(),
        "Samples/a.wav"
    );

    let kit_folder = root.path().join("Garage Kit");

    std::fs::create_dir_all(&kit_folder).unwrap();
    super::drumgizmo::tests::kit(&kit_folder);

    let kit = import(&content, &kit_folder, &kit_folder, &|_, _| {}).unwrap();
    let kit_pack = ContentStore::new(content.clone()).summary(&kit.id).unwrap();
    let drums = &kit_pack.instruments[0];
    let map = drums.drum_map.as_ref().unwrap();

    assert_eq!(kit_pack.error, None, "{:?}", kit.notes);
    assert_eq!(drums.roles, vec!["drums"]);
    assert!(map["k"].notes.contains(&36), "{map:?}");
    assert_eq!(map["h"].notes, vec![42]);
    assert_eq!(map["o"].notes, vec![46]);
    assert!(kit
        .notes
        .iter()
        .any(|note| note.contains("microphones mixed to stereo")));
}

#[cfg(unix)]
#[test]
fn files_linked_from_outside_the_library_neither_verify_nor_locate() {
    use std::os::unix::fs::symlink;

    let root = tempfile::tempdir().unwrap();
    let content = root.path().join("content");
    let library = library(root.path());
    let imported = import(&content, &library, &library, &|_, _| {}).unwrap();
    let store = ContentStore::new(content.clone());
    let pack = content.join(&imported.id);

    std::fs::rename(library.join("Felt"), library.join("Felt Real")).unwrap();
    symlink(library.join("Felt Real"), library.join("Felt")).unwrap();
    assert!(store.verify(&imported.id).unwrap().valid);

    let outside = root.path().join("Elsewhere");

    std::fs::create_dir_all(&outside).unwrap();
    std::fs::rename(library.join("Strings"), outside.join("Strings")).unwrap();
    symlink(outside.join("Strings"), library.join("Strings")).unwrap();
    assert!(!store.verify(&imported.id).unwrap().valid);
    assert!(relocate(&pack, &library).is_err());

    std::fs::remove_file(library.join("Strings")).unwrap();
    std::fs::rename(outside.join("Strings"), library.join("Strings")).unwrap();
    assert!(store.verify(&imported.id).unwrap().valid);

    std::fs::rename(
        library.join("Samples/Piano C4.wav"),
        outside.join("Piano C4.wav"),
    )
    .unwrap();
    symlink(
        outside.join("Piano C4.wav"),
        library.join("Samples/Piano C4.wav"),
    )
    .unwrap();
    assert!(!store.verify(&imported.id).unwrap().valid);
    assert!(relocate(&pack, &library).is_err());
    std::fs::remove_dir_all(&library).unwrap();

    let verified = store.verify(&imported.id).unwrap();
    let missing = verified
        .issues
        .iter()
        .filter(|issue| {
            issue
                .path
                .starts_with(crate::content::manifest::LIBRARY_PATH_PREFIX)
        })
        .collect::<Vec<_>>();

    assert!(!verified.valid);
    assert!(!missing.is_empty());
    assert!(missing.iter().all(|issue| issue.state == "missing"));
}

#[test]
fn an_instrument_off_the_reference_keys_is_measured_on_its_own_keys() {
    let root = tempfile::tempdir().unwrap();
    let content = root.path().join("content");
    let library = root.path().join("Scratches");

    sine(&library.join("samples/push.wav"), 880.0);
    std::fs::write(
        library.join("scratches.sfz"),
        "<control> default_path=samples/
<region> key=29 pitch_keycenter=29 loop_mode=one_shot sample=push.wav
",
    )
    .unwrap();

    let imported = import(&content, &library, &library, &|_, _| {}).unwrap();
    let pack = ContentStore::new(content).summary(&imported.id).unwrap();

    assert_eq!(pack.instruments.len(), 1, "{:?}", imported.notes);
}

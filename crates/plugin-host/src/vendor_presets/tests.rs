use std::path::PathBuf;

use nodaw_plugin_ipc::control::{PluginFormat, PluginInfo, PluginKind, StateFileFormat};

use super::*;

fn folder(name: &str) -> PathBuf {
    let folder = std::env::temp_dir().join(format!(
        "nodaw-vendor-presets-{name}-{}",
        std::process::id()
    ));

    let _ = std::fs::remove_dir_all(&folder);
    std::fs::create_dir_all(&folder).unwrap();

    folder
}

fn vendor(extension: &str) -> &'static Vendor {
    VENDORS
        .iter()
        .find(|vendor| vendor.extension == extension)
        .unwrap()
}

fn plugin(name: &str) -> PluginInfo {
    PluginInfo {
        id: format!("test.{name}"),
        format: PluginFormat::Clap,
        name: name.into(),
        vendor: String::new(),
        version: String::new(),
        features: Vec::new(),
        kind: PluginKind::Instrument,
        audio_inputs: Vec::new(),
        audio_outputs: Vec::new(),
        note_inputs: Vec::new(),
        params: Vec::new(),
        error: None,
    }
}

fn odin_stream() -> Vec<u8> {
    let mut stream = b"Odin\0".to_vec();

    stream.extend([0, 1, 1]);
    stream.extend(b"misc\0");
    stream.extend([1, 1]);
    stream.extend(b"version\0");
    stream.extend([1, 5, 1, 2, 0, 0, 0]);
    stream.push(0);

    stream
}

fn obxf_program(name: &str, plugin_id: &[u8; 4], chunk: &[u8]) -> Vec<u8> {
    let mut program = b"CcnK".to_vec();
    let mut padded = name.as_bytes().to_vec();

    padded.resize(28, 0);
    program.extend(((chunk.len() + 52) as u32).to_be_bytes());
    program.extend(b"FPCh");
    program.extend(1u32.to_be_bytes());
    program.extend(plugin_id);
    program.extend(1u32.to_be_bytes());
    program.extend(1u32.to_be_bytes());
    program.extend(padded);
    program.extend((chunk.len() as u32).to_be_bytes());
    program.extend(chunk);

    program
}

#[test]
fn each_vendor_names_its_plugins_and_only_those() {
    assert!(vendor("vital").plays(&plugin("Vitalium")));
    assert!(vendor("vital").plays(&plugin("Vital")));
    assert!(vendor("fxp").plays(&plugin("OB-Xf")));
    assert!(vendor("odin").plays(&plugin("Odin 2")));
    assert!(vendor("odin").plays(&plugin("Odin2")));
    assert!(vendor("noisemakerpreset").plays(&plugin("TAL-NoiseMaker")));
    assert!(!vendor("odin").plays(&plugin("Odinson")));
    assert!(presets(&[plugin("Surge XT")]).is_empty());
    assert!(folders(&[plugin("Surge XT")]).is_empty());
}

#[test]
fn a_vital_preset_names_its_style_author_and_comments() {
    let root = folder("vital");
    let file = root.join("Deep.vital");
    let ids = ["test.Vital".to_string()];

    std::fs::write(
        &file,
        r#"{"author":"Ann","comments":"A deep one","preset_name":"Deep Bass","preset_style":"Bass","settings":{}}"#,
    )
    .unwrap();

    let preset = read(vendor("vital"), std::path::Path::new("/"), &file, &ids).unwrap();

    assert_eq!(preset.name, "Deep Bass");
    assert_eq!(preset.features, ["Bass"]);
    assert_eq!(preset.creators, ["Ann"]);
    assert_eq!(preset.description.as_deref(), Some("A deep one"));
    assert_eq!(preset.key.as_deref(), Some(StateFileFormat::Raw.key()));
    assert_eq!(preset.plugin_ids, ids);

    std::fs::remove_dir_all(&root).unwrap();
}

#[test]
fn odin_and_tal_presets_take_their_folder_as_category() {
    let root = folder("folders");
    let odin = root.join("Factory Presets/Chiptune/Rect.odin");
    let tal = root.join("Factory Presets/BASS/Mix.noisemakerpreset");

    std::fs::create_dir_all(odin.parent().unwrap()).unwrap();
    std::fs::create_dir_all(tal.parent().unwrap()).unwrap();
    std::fs::write(&odin, odin_stream()).unwrap();
    std::fs::write(&tal, "<?xml version=\"1.0\"?>\n<tal curprogram=\"0\"><programs><program volume=\"0.5\"/></programs></tal>").unwrap();

    let odin = read(vendor("odin"), std::path::Path::new("/"), &odin, &[]).unwrap();
    let tal = read(
        vendor("noisemakerpreset"),
        std::path::Path::new("/"),
        &tal,
        &[],
    )
    .unwrap();

    assert_eq!(
        (odin.name.as_str(), odin.features.as_slice()),
        ("Rect", ["Chiptune".to_string()].as_slice())
    );
    assert_eq!(
        odin.key.as_deref(),
        Some(StateFileFormat::JuceValueTree.key())
    );
    assert_eq!(
        (tal.name.as_str(), tal.features.as_slice()),
        ("Mix", ["BASS".to_string()].as_slice())
    );
    assert_eq!(tal.key.as_deref(), Some(StateFileFormat::JuceXml.key()));

    std::fs::remove_dir_all(&root).unwrap();
}

#[test]
fn malformed_empty_or_oversized_files_are_left_out() {
    let root = folder("malformed");
    let cases = [
        ("broken.vital", b"{\"author\":".to_vec()),
        ("no-settings.vital", b"{\"author\":\"Ann\"}".to_vec()),
        ("empty.vital", Vec::new()),
        ("other.odin", b"Surge\0\0\0".to_vec()),
        ("cut.odin", odin_stream()[..12].to_vec()),
        ("plain.noisemakerpreset", b"<surge/>".to_vec()),
        ("binary.noisemakerpreset", vec![0xff, 0xfe, 0x00]),
        ("huge.vital", vec![b' '; STATE_FILE_LIMIT as usize + 1]),
    ];

    for (name, bytes) in cases {
        let file = root.join(name);
        let extension = file.extension().unwrap().to_string_lossy().into_owned();

        std::fs::write(&file, bytes).unwrap();
        assert!(
            read(vendor(&extension), std::path::Path::new("/"), &file, &[]).is_none(),
            "{name}"
        );
    }

    std::fs::remove_dir_all(&root).unwrap();
}

#[test]
fn each_format_becomes_the_state_its_plugin_reads() {
    let raw = state(StateFileFormat::Raw, b"{\"settings\":{}}").unwrap();
    let tal = state(StateFileFormat::JuceXml, b"<tal a=\"1\"/>").unwrap();
    let odin = state(StateFileFormat::JuceValueTree, &odin_stream()).unwrap();
    let xml = b"<Odin><misc version=\"2\"/></Odin>";

    assert_eq!(raw, b"{\"settings\":{}}");
    assert_eq!(&tal[..4], b"VC2!");
    assert_eq!(&odin[8..8 + xml.len()], xml);
    assert!(state(StateFileFormat::JuceValueTree, b"Odin")
        .unwrap_err()
        .starts_with("cannot read the preset"));
    assert!(state(StateFileFormat::JuceXml, &[0xff]).is_err());
}

#[test]
fn an_obxf_patch_is_its_chunk_and_names_its_folder_as_category() {
    let root = folder("obxf");
    let file = root.join("Brass/Stabs.fxp");
    let chunk = xml_chunk();

    std::fs::create_dir_all(file.parent().unwrap()).unwrap();
    std::fs::write(&file, obxf_program("Brass Stabs", b"OBXf", &chunk)).unwrap();

    let preset = read(vendor("fxp"), std::path::Path::new("/"), &file, &[]).unwrap();

    assert_eq!(
        (preset.name.as_str(), preset.features.as_slice()),
        ("Brass Stabs", ["Brass".to_string()].as_slice())
    );
    assert_eq!(preset.key.as_deref(), Some(StateFileFormat::FxpChunk.key()));
    assert_eq!(
        state(
            StateFileFormat::FxpChunk,
            &obxf_program("Stabs", b"OBXf", &chunk)
        )
        .unwrap(),
        obxf::state(&chunk)
    );

    let other = obxf_program("Other", b"Sh2k", &chunk);
    let cut = obxf_program("Cut", b"OBXf", &chunk)[..80].to_vec();

    std::fs::write(root.join("other.fxp"), other).unwrap();
    std::fs::write(root.join("cut.fxp"), &cut).unwrap();

    assert!(read(
        vendor("fxp"),
        std::path::Path::new("/"),
        &root.join("other.fxp"),
        &[]
    )
    .is_none());
    assert!(read(
        vendor("fxp"),
        std::path::Path::new("/"),
        &root.join("cut.fxp"),
        &[]
    )
    .is_none());
    assert!(state(StateFileFormat::FxpChunk, &cut).is_err());

    std::fs::remove_dir_all(&root).unwrap();
}

fn xml_chunk() -> Vec<u8> {
    juce::xml_state("<OB-Xf ob-xf_version=\"2025-12-13\" Volume=\"0.4\" programName=\"Stabs\"/>")
}

#[test]
fn an_obxf_patch_becomes_the_single_program_state_the_plugin_reads() {
    let state = state(
        StateFileFormat::FxpChunk,
        &obxf_program("Stabs", b"OBXf", &xml_chunk()),
    )
    .unwrap();
    let xml = std::str::from_utf8(&state[8..state.len() - 1]).unwrap();

    assert_eq!(&state[..4], b"VC2!");
    assert_eq!(
        xml,
        "<OB-Xf ob-xf_version=\"2025-12-13\" single-program-format=\"1\"><program Volume=\"0.4\" programName=\"Stabs\"/><dawExtraState><DAWExtraState version=\"1\" selectedLFOIndex=\"0\" impliedScaleFactor=\"1.0\"/></dawExtraState></OB-Xf>"
    );

    let own = juce::xml_state(
        "<OB-Xf ob-xf_version=\"1\" single-program-format=\"1\"><program Volume=\"1\"/></OB-Xf>",
    );

    assert_eq!(obxf::state(&own), own);
    assert_eq!(obxf::state(b"not xml"), b"not xml");
}

#[test]
fn a_uhe_preset_reads_its_meta_block_and_only_vst3_builds_play_it() {
    let uhe = vendor("h2p");
    let preset = b"/*@Meta\n\nBank:\n'Factory'\n\nAuthor:\n'Howard Scarr'\n\nDescription:\n'warm pad'\n\n*/\n\n#AM=Podolski\n#Vers=10201\n";
    let metadata = (uhe.read)(preset).unwrap();
    let mut vst3 = plugin("Podolski");

    assert_eq!(metadata.author.as_deref(), Some("Howard Scarr"));
    assert_eq!(metadata.description.as_deref(), Some("warm pad"));
    assert!((uhe.read)(b"not a preset").is_none());
    assert!(!uhe.plays(&vst3));

    vst3.format = PluginFormat::Vst3;

    assert!(uhe.plays(&vst3));
    assert!((uhe.folders)("Podolski")
        .iter()
        .all(|folder| folder.ends_with("Podolski")
            || folder.ends_with("Podolski/Presets")
            || folder.ends_with("Podolski.data/Presets")));
}

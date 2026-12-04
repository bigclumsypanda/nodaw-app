use super::*;

fn wav(path: &Path, channels: u16, level: f32) {
    let spec = hound::WavSpec {
        channels,
        sample_rate: 48_000,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };
    let mut writer = hound::WavWriter::create(path, spec).unwrap();

    for frame in 0..2_400 {
        for channel in 0..channels {
            let value =
                level * (1.0 - frame as f32 / 2_400.0) * if channel == 0 { 1.0 } else { 0.5 };

            writer.write_sample((value * 32_000.0) as i16).unwrap();
        }
    }

    writer.finalize().unwrap();
}

pub fn kit(folder: &Path) -> PathBuf {
    for (name, hits) in [
        ("Kick", 3),
        ("HihatOpen", 2),
        ("HihatClosed", 2),
        ("HihatPedal", 1),
    ] {
        let dir = folder.join(name).join("samples");

        fs::create_dir_all(&dir).unwrap();

        let mut samples = String::new();

        let through = if name == "Kick" {
            "../Kick/samples"
        } else {
            "samples"
        };

        for hit in 0..hits {
            wav(&dir.join(format!("{hit}.wav")), 3, 0.2 + 0.3 * hit as f32);
            samples.push_str(&format!(
                r#"<sample name="{name}-{hit}" power="{}"><audiofile channel="Close" file="{through}/{hit}.wav" filechannel="1"/><audiofile channel="OHL" file="{through}/{hit}.wav" filechannel="2"/><audiofile channel="AmbR" file="{through}/{hit}.wav" filechannel="3"/></sample>"#,
                0.1 * (hit + 1) as f64
            ));
        }

        fs::write(
            folder.join(name).join(format!("{name}.xml")),
            format!(r#"<?xml version="1.0" encoding="UTF-8"?><instrument version="2.0" name="{name}"><samples>{samples}</samples></instrument>"#),
        )
        .unwrap();
    }

    let map = |name: &str| {
        format!(
            r#"<channelmap in="Close" out="{name}Close" main="true"/><channelmap in="OHL" out="OHL"/><channelmap in="AmbR" out="AmbR"/>"#
        )
    };

    fs::write(
        folder.join("midimap.xml"),
        r#"<?xml version="1.0"?><midimap><map note="36" instr="Kick"/><map note="35" instr="Kick"/><map note="46" instr="HihatOpen"/><map note="42" instr="HihatClosed"/><map note="44" instr="HihatPedal"/></midimap>"#,
    )
    .unwrap();

    let kit = folder.join("Garage Kit.xml");

    fs::write(
        &kit,
        format!(
            r#"<?xml version="1.0" encoding="UTF-8"?><drumkit version="2.0.0" samplerate="48000"><channels><channel name="KickClose"/><channel name="OHL"/><channel name="AmbR"/></channels><instruments><instrument name="Kick" file="Kick/Kick.xml">{}</instrument><instrument name="HihatOpen" group="hihat" file="HihatOpen/HihatOpen.xml">{}</instrument><instrument name="HihatClosed" group="hihat" file="HihatClosed/HihatClosed.xml">{}<chokes><choke instrument="HihatOpen"/></chokes></instrument><instrument name="HihatPedal" group="hihat" file="HihatPedal/HihatPedal.xml">{}<chokes><choke instrument="HihatOpen"/></chokes></instrument></instruments></drumkit>"#,
            map("Kick"),
            map("Hat"),
            map("Hat"),
            map("Hat")
        ),
    )
    .unwrap();

    kit
}

#[test]
fn a_kit_mixes_to_stereo_layers_with_its_midi_map_and_chokes() {
    let root = tempfile::tempdir().unwrap();
    let kit_path = kit(root.path());
    let out = root.path().join("out");

    assert!(is_kit(&kit_path));
    assert_eq!(kit_in(root.path()), Some(kit_path.clone()));

    let converted = convert(&kit_path, &out).unwrap();

    assert!(converted.sfz.contains(
        "<region> key=35 lovel=1 hivel=42 lorand=0.0000 hirand=1.0000 sample=01-kick/01.wav"
    ));
    assert!(converted.sfz.contains("<region> key=36 lovel=85 hivel=127"));
    assert!(converted
        .sfz
        .contains("<group> group_label=HihatOpen group=2 off_by=3"));
    assert!(converted
        .sfz
        .contains("<group> group_label=HihatPedal group=3\n"));

    let reader = hound::WavReader::open(out.join("01-kick/01.wav")).unwrap();

    assert_eq!(reader.spec().channels, 2);
    assert_eq!(reader.spec().sample_format, hound::SampleFormat::Float);
    let first: Vec<f32> = reader
        .into_samples::<f32>()
        .take(2)
        .map(Result::unwrap)
        .collect();

    assert!(first[0] > first[1], "{first:?}");
    assert!(placement("AmbR").0 < 1e-6 && placement("AmbLeft").1 < 1e-6);
    assert_eq!(placement("Cowbell"), placement("Snare top"));
    assert!(placement("KickClose").0 > placement("OHL").1);
}

#[test]
fn a_hit_outside_the_kit_folder_leaves_its_instrument_out() {
    let root = tempfile::tempdir().unwrap();
    let kit_path = kit(root.path());
    let xml = root.path().join("HihatPedal/HihatPedal.xml");
    let escaped = fs::read_to_string(&xml)
        .unwrap()
        .replace("samples/0.wav", "../../outside.wav");

    fs::write(&xml, escaped).unwrap();

    let converted = convert(&kit_path, &root.path().join("out")).unwrap();

    assert!(!converted.sfz.contains("HihatPedal"));
    assert!(
        converted
            .notes
            .iter()
            .any(|note| note.starts_with("HihatPedal:")
                && note.contains("outside the library folder")),
        "{:?}",
        converted.notes
    );
}

use super::*;

fn manifest_json() -> String {
    serde_json::json!({
        "format": { "id": "nodaw/pack", "version": 1 },
        "id": "test-pack",
        "name": "Test Pack",
        "version": "1.0.0",
        "license": { "id": "CC0-1.0", "author": "Someone", "source": "https://example.com/src" },
        "files": [
            { "path": "a.sfz", "sha256": "a".repeat(64), "bytes": 10 },
            { "path": "samples/c.wav", "sha256": "b".repeat(64), "bytes": 20 }
        ],
        "instruments": [
            { "id": "test-pack/one", "name": "One", "path": "a.sfz", "roles": ["keys"], "tags": ["test"], "description": "A test instrument." }
        ]
    })
    .to_string()
}

#[test]
fn pack_hash_matches_the_pinned_cross_language_fixture() {
    let manifest = PackManifest::parse(include_str!(
        "../../../../tests/Support/Bench/Fixtures/pack-manifest.fixture.json"
    ))
    .expect("fixture manifest");

    assert_eq!(
        manifest.pack_hash().unwrap(),
        "d27f0f4345d6ad2cef7eb6cc0d528f6a81a2c8070259061257e0e1893c6fb724"
    );
}

#[test]
fn parses_and_hashes_deterministically() {
    let manifest = PackManifest::parse(&manifest_json()).expect("manifest");
    let value: serde_json::Value = serde_json::from_str(&manifest_json()).unwrap();
    let pretty = serde_json::to_string_pretty(&value).unwrap();
    let other = PackManifest::parse(&pretty).expect("manifest");

    assert_eq!(manifest.pack_hash().unwrap(), other.pack_hash().unwrap());

    let mut changed: serde_json::Value = serde_json::from_str(&manifest_json()).unwrap();

    changed["version"] = serde_json::json!("1.0.1");

    let changed = PackManifest::parse(&changed.to_string()).unwrap();

    assert_ne!(manifest.pack_hash().unwrap(), changed.pack_hash().unwrap());
}

#[test]
fn rejects_instruments_claiming_another_pack_namespace() {
    let mut value: serde_json::Value = serde_json::from_str(&manifest_json()).unwrap();
    value["instruments"][0]["id"] = serde_json::json!("other-pack/one");

    assert!(PackManifest::parse(&value.to_string())
        .unwrap_err()
        .contains("namespaced"));
}

#[test]
fn rejects_control_characters_and_overlong_tags() {
    let mut value: serde_json::Value = serde_json::from_str(&manifest_json()).unwrap();

    value["name"] = serde_json::json!("Bad\u{7}Name");

    assert!(PackManifest::parse(&value.to_string())
        .unwrap_err()
        .contains("control"));

    let mut value: serde_json::Value = serde_json::from_str(&manifest_json()).unwrap();

    value["instruments"][0]["tags"] = serde_json::json!(["x".repeat(25)]);

    assert!(PackManifest::parse(&value.to_string()).is_err());
}

#[test]
fn rejects_policy_and_shape_violations() {
    let mut value: serde_json::Value = serde_json::from_str(&manifest_json()).unwrap();

    value["license"]["id"] = serde_json::json!("CC-BY-NC-4.0");

    assert!(PackManifest::parse(&value.to_string())
        .unwrap_err()
        .contains("allowlist"));

    let mut value: serde_json::Value = serde_json::from_str(&manifest_json()).unwrap();

    value["files"][0]["path"] = serde_json::json!("../escape.sfz");

    assert!(PackManifest::parse(&value.to_string()).is_err());

    let mut value: serde_json::Value = serde_json::from_str(&manifest_json()).unwrap();

    value["files"][0]["path"] = serde_json::json!("tools/thing.exe");

    assert!(PackManifest::parse(&value.to_string())
        .unwrap_err()
        .contains("extension"));

    let mut value: serde_json::Value = serde_json::from_str(&manifest_json()).unwrap();

    value["instruments"][0]["roles"] = serde_json::json!(["guitar"]);

    assert!(PackManifest::parse(&value.to_string())
        .unwrap_err()
        .contains("role"));

    let mut value: serde_json::Value = serde_json::from_str(&manifest_json()).unwrap();

    value["instruments"][0]["path"] = serde_json::json!("samples/c.wav");

    assert!(PackManifest::parse(&value.to_string()).is_err());
}

#[test]
fn soundfont_instruments_name_their_preset() {
    let mut value: serde_json::Value = serde_json::from_str(&manifest_json()).unwrap();

    value["files"][0]["path"] = serde_json::json!("gm.sf2");
    value["instruments"][0]["path"] = serde_json::json!("gm.sf2");
    value["instruments"][0]["bank"] = serde_json::json!(128);
    value["instruments"][0]["program"] = serde_json::json!(25);
    value["instruments"][0]["tier"] = serde_json::json!("gm");

    assert!(PackManifest::parse(&value.to_string()).is_ok());

    let mut cases = Vec::new();
    let mut without_program = value.clone();

    without_program["instruments"][0]
        .as_object_mut()
        .unwrap()
        .remove("program");
    cases.push((without_program, "bank and program"));

    let mut high_bank = value.clone();

    high_bank["instruments"][0]["bank"] = serde_json::json!(129);
    cases.push((high_bank, "bank 0..128"));

    let mut unknown_tier = value.clone();

    unknown_tier["instruments"][0]["tier"] = serde_json::json!("premium");
    cases.push((unknown_tier, "unknown tier"));

    let mut sfz_with_bank: serde_json::Value = serde_json::from_str(&manifest_json()).unwrap();

    sfz_with_bank["instruments"][0]["bank"] = serde_json::json!(0);
    cases.push((sfz_with_bank, "an .sf2 bank"));

    for (manifest, expected) in cases {
        let error = PackManifest::parse(&manifest.to_string()).unwrap_err();

        assert!(error.contains(expected), "{error}");
    }
}

#[test]
fn drum_maps_are_bounded() {
    let mut value: serde_json::Value = serde_json::from_str(&manifest_json()).unwrap();

    value["instruments"][0]["drumMap"] = serde_json::json!({
        "k": { "notes": [36] },
        "o": { "notes": [46], "cc": { "4": 127 } }
    });

    assert!(PackManifest::parse(&value.to_string()).is_ok());

    for (map, expected) in [
        (serde_json::json!({}), "1..48 lanes"),
        (
            serde_json::json!({ "K": { "notes": [36] } }),
            "invalid drum lane",
        ),
        (
            serde_json::json!({ "k": { "notes": [] } }),
            "1..8 MIDI notes",
        ),
        (
            serde_json::json!({ "k": { "notes": [200] } }),
            "1..8 MIDI notes",
        ),
        (
            serde_json::json!({ "o": { "notes": [46], "cc": { "x": 1 } } }),
            "invalid controller",
        ),
    ] {
        value["instruments"][0]["drumMap"] = map;

        let error = PackManifest::parse(&value.to_string()).unwrap_err();

        assert!(error.contains(expected), "{error}");
    }
}

#[test]
fn articulations_name_known_techniques_with_switching_forms() {
    let mut value: serde_json::Value = serde_json::from_str(&manifest_json()).unwrap();

    value["files"]
        .as_array_mut()
        .unwrap()
        .push(serde_json::json!({ "path": "pizz.sfz", "sha256": "c".repeat(64), "bytes": 10 }));
    value["instruments"][0]["articulations"] = serde_json::json!({
        "sustain": { "path": "a.sfz" },
        "pizzicato": { "path": "pizz.sfz", "gainDb": 4.5 },
        "tremolo": { "keyswitch": 24 },
        "spiccato": { "cc": { "controller": 32, "value": 10 } },
        "palm-mute": { "keyswitch": 24, "cc": { "controller": 70, "value": 110 } }
    });
    value["instruments"][0]["defaultArticulation"] = serde_json::json!("sustain");
    value["instruments"][0]["dynamicsCc"] = serde_json::json!(1);

    assert!(PackManifest::parse(&value.to_string()).is_ok());

    for (articulations, default, expected) in [
        (
            serde_json::json!({ "wobble": { "keyswitch": 24 } }),
            "wobble",
            "unknown articulation",
        ),
        (
            serde_json::json!({ "sustain": {} }),
            "sustain",
            "needs a keyswitch, cc or path",
        ),
        (
            serde_json::json!({ "sustain": { "keyswitch": 200 } }),
            "sustain",
            "0..127",
        ),
        (
            serde_json::json!({ "sustain": { "path": "missing.sfz" } }),
            "sustain",
            "in the file list",
        ),
        (
            serde_json::json!({ "sustain": { "keyswitch": 24, "gainDb": 3 } }),
            "sustain",
            "gainDb",
        ),
        (
            serde_json::json!({ "sustain": { "keyswitch": 24 } }),
            "pizzicato",
            "defaultArticulation",
        ),
    ] {
        value["instruments"][0]["articulations"] = articulations;
        value["instruments"][0]["defaultArticulation"] = serde_json::json!(default);

        let error = PackManifest::parse(&value.to_string()).unwrap_err();

        assert!(error.contains(expected), "{error}");
    }
}

#[test]
fn default_chain_names_a_known_instrument_chain() {
    let mut value: serde_json::Value = serde_json::from_str(&manifest_json()).unwrap();

    value["instruments"][0]["defaultChain"] = serde_json::json!("guitar-crunch");
    value["instruments"][0]["chainGainDb"] = serde_json::json!(-4.5);

    assert!(PackManifest::parse(&value.to_string()).is_ok());

    value["instruments"][0]["chainGainDb"] = serde_json::json!(40);

    assert!(PackManifest::parse(&value.to_string())
        .unwrap_err()
        .contains("chainGainDb"));

    value["instruments"][0]["chainGainDb"] = serde_json::json!(-4.5);

    value["instruments"][0]["defaultChain"] = serde_json::json!("fuzz-pedal");

    let error = PackManifest::parse(&value.to_string()).unwrap_err();

    assert!(error.contains("unknown defaultChain"), "{error}");
}

#[test]
fn playable_range_and_tuning_are_ascending_midi_notes() {
    let mut value: serde_json::Value = serde_json::from_str(&manifest_json()).unwrap();

    value["instruments"][0]["playableRange"] = serde_json::json!([40, 86]);
    value["instruments"][0]["tuning"] = serde_json::json!([40, 45, 50, 55, 59, 64]);

    assert!(PackManifest::parse(&value.to_string()).is_ok());

    for (field, bad, expected) in [
        (
            "playableRange",
            serde_json::json!([86, 40]),
            "playableRange",
        ),
        ("tuning", serde_json::json!([45, 40]), "tuning"),
        ("tuning", serde_json::json!([]), "tuning"),
    ] {
        let mut broken = value.clone();

        broken["instruments"][0][field] = bad;

        let error = PackManifest::parse(&broken.to_string()).unwrap_err();

        assert!(error.contains(expected), "{error}");
    }
}

#[test]
fn one_shot_fields_name_a_fill_kit_a_listed_wav_and_a_file_origin() {
    let mut value: serde_json::Value = serde_json::from_str(&manifest_json()).unwrap();

    value["files"][1]["source"] =
        serde_json::json!("https://freesound.org/people/someone/sounds/1/");
    value["files"][1]["license"] = serde_json::json!("CC0-1.0");
    value["instruments"][0]["portable"] = serde_json::json!(true);
    value["instruments"][0]["drumMap"] = serde_json::json!({ "k": { "notes": [36] } });
    value["instruments"][0]["fillKit"] = serde_json::json!("drum/kit-trap");
    value["instruments"][0]["sample"] = serde_json::json!("samples/c.wav");
    value["instruments"][0]["category"] = serde_json::json!("impact");

    assert!(PackManifest::parse(&value.to_string()).is_ok());

    for (pointer, bad, expected) in [
        (
            "/instruments/0/fillKit",
            serde_json::json!("synth/pad"),
            "fillKit",
        ),
        (
            "/instruments/0/sample",
            serde_json::json!("samples/missing.wav"),
            "sample",
        ),
        (
            "/instruments/0/category",
            serde_json::json!("Impact!"),
            "category",
        ),
        (
            "/files/1/source",
            serde_json::json!("ftp://example.com"),
            "source",
        ),
        (
            "/files/1/license",
            serde_json::json!("GPL-3.0"),
            "allowlist",
        ),
    ] {
        let mut broken = value.clone();

        *broken.pointer_mut(pointer).unwrap() = bad;

        let error = PackManifest::parse(&broken.to_string()).unwrap_err();

        assert!(error.contains(expected), "{pointer}: {error}");
    }

    value["instruments"][0]["portable"] = serde_json::json!(false);

    assert!(PackManifest::parse(&value.to_string())
        .unwrap_err()
        .contains("portable instrument"));
}

fn model_pack_json() -> serde_json::Value {
    let file =
        |path: &str| serde_json::json!({ "path": path, "sha256": "c".repeat(64), "bytes": 10 });

    serde_json::json!({
        "format": { "id": "nodaw/pack", "version": 1 },
        "id": "perception-models",
        "name": "Perception models",
        "version": "1",
        "license": { "id": "CC-BY-4.0", "author": "Meta", "source": "https://example.com/aes" },
        "files": [
            file("CREDITS.txt"),
            file("models/aes.onnx"),
            file("models/aes.json"),
            file("models/clap-audio.onnx"),
            file("models/clap-text.onnx"),
            file("models/tokenizer.json")
        ],
        "models": [{
            "id": "perception-models/scores",
            "name": "Scores",
            "kind": "perception",
            "version": "1",
            "description": "Aesthetics and CLAP.",
            "runtime": "onnxruntime",
            "files": {
                "aesthetics": "models/aes.onnx",
                "aestheticsConfig": "models/aes.json",
                "clapAudio": "models/clap-audio.onnx",
                "clapText": "models/clap-text.onnx",
                "clapTokenizer": "models/tokenizer.json"
            }
        }]
    })
}

#[test]
fn model_packs_name_every_model_file_and_keep_them_out_of_instrument_packs() {
    let value = model_pack_json();

    assert!(PackManifest::parse(&value.to_string()).is_ok());

    let mut stray = value.clone();

    stray["files"].as_array_mut().unwrap().push(
        serde_json::json!({ "path": "models/extra.onnx", "sha256": "c".repeat(64), "bytes": 10 }),
    );
    assert!(PackManifest::parse(&stray.to_string())
        .unwrap_err()
        .contains("not used by any model"));

    let mut missing_role = value.clone();

    missing_role["models"][0]["files"]
        .as_object_mut()
        .unwrap()
        .remove("clapText");
    assert!(PackManifest::parse(&missing_role.to_string())
        .unwrap_err()
        .contains("exactly the files"));

    let mut wrong_runtime = value.clone();

    wrong_runtime["models"][0]["runtime"] = serde_json::json!("sa3");
    assert!(PackManifest::parse(&wrong_runtime.to_string())
        .unwrap_err()
        .contains("runtime of its kind"));

    let mut library = value.clone();

    library["files"].as_array_mut().unwrap().push(
        serde_json::json!({ "path": "runtime/libonnxruntime.so", "sha256": "c".repeat(64), "bytes": 10 }),
    );
    assert!(
        PackManifest::parse(&library.to_string()).is_err(),
        "a pack carries no code"
    );

    let mut tagged = value.clone();

    tagged["files"][1]["model"] = serde_json::json!("perception-models/other");
    assert!(PackManifest::parse(&tagged.to_string())
        .unwrap_err()
        .contains("unknown model"));

    let mut instrument_pack: serde_json::Value = serde_json::from_str(&manifest_json()).unwrap();

    instrument_pack["files"]
        .as_array_mut()
        .unwrap()
        .push(serde_json::json!({ "path": "model.onnx", "sha256": "c".repeat(64), "bytes": 10 }));
    assert!(PackManifest::parse(&instrument_pack.to_string())
        .unwrap_err()
        .contains("model pack"));
}

#[test]
fn the_stability_licence_is_accepted_for_its_pack_alone() {
    let mut value = model_pack_json();

    value["license"]["id"] = serde_json::json!("LicenseRef-StabilityAI-Community");
    assert!(PackManifest::parse(&value.to_string())
        .unwrap_err()
        .contains("allowlist"));

    value["id"] = serde_json::json!("stable-audio-sfx");
    value["models"][0]["id"] = serde_json::json!("stable-audio-sfx/scores");
    assert!(PackManifest::parse(&value.to_string()).is_ok());

    value["files"][1]["license"] = serde_json::json!("LicenseRef-Gemma");
    assert!(PackManifest::parse(&value.to_string()).is_ok());
}

#[test]
fn gear_packs_list_every_capture_and_ir_and_keep_captures_out_of_other_packs() {
    let file =
        |path: &str| serde_json::json!({ "path": path, "sha256": "c".repeat(64), "bytes": 10 });
    let value = serde_json::json!({
        "format": { "id": "nodaw/pack", "version": 1 },
        "id": "cabinets-cc0",
        "name": "CC0 cabinets",
        "version": "1",
        "license": { "id": "CC0-1.0", "author": "Jester Dyne", "source": "https://example.com/brutal" },
        "files": [file("LICENSE.txt"), file("gear/v30-sm57.wav"), file("gear/plexi.nam")],
        "gear": [
            { "kind": "cab", "path": "gear/v30-sm57.wav", "name": "V30 SM57", "tags": ["4x12", "v30"] },
            { "kind": "amp", "path": "gear/plexi.nam", "name": "Plexi" }
        ]
    });

    assert!(PackManifest::parse(&value.to_string()).is_ok());

    let mut stray = value.clone();
    stray["files"]
        .as_array_mut()
        .unwrap()
        .push(file("gear/extra.wav"));
    assert!(PackManifest::parse(&stray.to_string())
        .unwrap_err()
        .contains("not a listed capture or IR"));

    let mut wrong_kind = value.clone();
    wrong_kind["gear"][1]["kind"] = serde_json::json!("cab");
    assert!(PackManifest::parse(&wrong_kind.to_string())
        .unwrap_err()
        .contains(".wav"));

    let mut mixed = value.clone();
    mixed["instruments"] =
        serde_json::from_str::<serde_json::Value>(&manifest_json()).unwrap()["instruments"].clone();
    assert!(PackManifest::parse(&mixed.to_string()).is_err());

    let mut instrument_pack: serde_json::Value = serde_json::from_str(&manifest_json()).unwrap();
    instrument_pack["files"]
        .as_array_mut()
        .unwrap()
        .push(file("plexi.nam"));
    assert!(PackManifest::parse(&instrument_pack.to_string())
        .unwrap_err()
        .contains("gear pack"));
}

#[test]
fn user_packs_carry_all_their_marks_and_curated_packs_none() {
    let user = || {
        let mut value: serde_json::Value = serde_json::from_str(&manifest_json()).unwrap();

        value["id"] = serde_json::json!("user-strings");
        value["instruments"][0]["id"] = serde_json::json!("user-strings/one");
        value["instruments"].as_array_mut().unwrap().push(serde_json::json!({ "id": "user-strings/bank", "name": "Bank", "path": "library/Banks/My Bank.sf2", "bank": 0, "program": 3, "roles": ["keys"], "tags": [], "description": "A preset." }));
        value["license"] = serde_json::json!({ "id": "user-owned", "author": "You", "source": "" });
        value["origin"] = serde_json::json!("user");
        value["library"] =
            serde_json::json!({ "path": absolute("me/Libraries/Strings"), "format": "mixed" });
        value
    };
    let parsed = PackManifest::parse(&user().to_string()).expect("user pack");

    assert!(parsed.is_user());

    let mut moved = user();

    moved["library"]["path"] = serde_json::json!(absolute("disk/Strings"));
    assert_eq!(
        PackManifest::parse(&moved.to_string())
            .unwrap()
            .pack_hash()
            .unwrap(),
        parsed.pack_hash().unwrap()
    );

    for (field, value) in [
        ("origin", serde_json::Value::Null),
        ("library", serde_json::Value::Null),
        (
            "license",
            serde_json::json!({ "id": "CC0-1.0", "author": "You", "source": "" }),
        ),
        ("id", serde_json::json!("strings")),
    ] {
        let mut broken = user();

        if value.is_null() {
            broken.as_object_mut().unwrap().remove(field);
        } else {
            broken[field] = value;
        }

        assert!(PackManifest::parse(&broken.to_string()).is_err(), "{field}");
    }

    let mut escaping = user();

    escaping["instruments"][1]["path"] = serde_json::json!("library/../x.sf2");
    assert!(PackManifest::parse(&escaping.to_string()).is_err());

    let mut curated: serde_json::Value = serde_json::from_str(&manifest_json()).unwrap();

    curated["license"]["id"] = serde_json::json!("user-owned");
    assert!(PackManifest::parse(&curated.to_string()).is_err());
}

fn absolute(rest: &str) -> String {
    if cfg!(windows) {
        format!("C:/{rest}")
    } else {
        format!("/home/{rest}")
    }
}

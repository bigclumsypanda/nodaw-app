use nodaw_lib::format::container::{AssetEntry, ContainerEntries, SongEntry};
use nodaw_lib::format::project::{open::open_project, write::write_project_entries};
use sha2::{Digest, Sha256};

fn sha(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

fn manifest(frozen: &[&str]) -> String {
    let frozen: Vec<String> = frozen
        .iter()
        .map(|hash| {
            format!(r#"{{"track":"lead","hash":"{hash}","fingerprint":"0123abcd","frames":48000}}"#)
        })
        .collect();

    format!(
        r#"{{"format":{{"id":"nodaw/project","version":3}},"project":{{"id":"p1","name":"Song","createdAt":"2026-10-07T00:00:00Z","updatedAt":"2026-10-07T00:00:00Z"}},"songs":[{{"id":"s1","name":"Song 1","createdAt":"2026-10-07T00:00:00Z","updatedAt":"2026-10-07T00:00:00Z","frozen":[{}]}}],"plugins":[{{"id":"org.nodaw.test.tone","version":"1.0.0","vendor":"NoDAW tests","name":"Test Tone","format":"clap"}}]}}"#,
        frozen.join(",")
    )
}

fn songs() -> Vec<SongEntry> {
    vec![SongEntry {
        id: "s1".into(),
        score: "song tempo=120\nplugin tone = org.nodaw.test.tone\n".into(),
    }]
}

fn sound(state: Option<&str>) -> AssetEntry {
    let state = state.map_or("null".to_string(), |state| format!("\"{state}\""));

    AssetEntry::new(
        "tone/warm.json",
        format!(r#"{{"origin":{{"file":null,"key":"loud"}},"params":{{"1":0.8}},"pluginId":"org.nodaw.test.tone","pluginVersion":"1.0.0","stateSha256":{state}}}"#).into_bytes(),
    )
}

fn flac() -> Vec<u8> {
    let mut bytes = b"fLaC".to_vec();

    bytes.extend_from_slice(&[0, 0, 0, 34]);
    bytes
}

fn project(
    plugins: Vec<AssetEntry>,
    states: Vec<AssetEntry>,
    frozen: Vec<AssetEntry>,
    declared: &[&str],
) -> Result<Vec<u8>, String> {
    write_project_entries(&ContainerEntries {
        manifest: manifest(declared),
        songs: songs(),
        plugins,
        plugin_states: states,
        frozen,
        ..ContainerEntries::default()
    })
    .map_err(|error| error.to_string())
}

#[test]
fn a_plugin_sound_with_its_state_and_a_frozen_stem_opens() {
    let state = vec![7u8; 4_000];
    let hash = sha(&state);
    let stem = "a".repeat(64);
    let bytes = project(
        vec![sound(Some(&hash))],
        vec![AssetEntry::new(format!("{hash}.state"), state)],
        vec![AssetEntry::new(format!("{stem}.flac"), flac())],
        &[&stem],
    )
    .expect("valid project");
    let document = open_project(&bytes).expect("opens");

    assert_eq!(document.plugins[0].name, "tone/warm.json");
    assert_eq!(document.plugin_states[0].size, 4_000);
    assert_eq!(document.manifest.plugins[0].id, "org.nodaw.test.tone");
    assert_eq!(document.manifest.songs[0].frozen[0].hash, stem);

    assert!(project(vec![sound(None)], Vec::new(), Vec::new(), &[&stem]).is_ok());
}

#[test]
fn a_plugin_with_empty_optional_metadata_saves_and_opens() {
    let manifest = manifest(&[]).replace(
        r#""version":"1.0.0","vendor":"NoDAW tests""#,
        r#""version":"","vendor":"""#,
    );
    let sound = AssetEntry::new(
        "tone/hall.json",
        r#"{"origin":{"file":"/presets/Hall.fxp","key":""},"params":{},"pluginId":"org.nodaw.test.tone","pluginVersion":"","stateSha256":null}"#.as_bytes().to_vec(),
    );
    let bytes = write_project_entries(&ContainerEntries {
        manifest,
        songs: songs(),
        plugins: vec![sound],
        ..ContainerEntries::default()
    })
    .expect("valid project");
    let document = open_project(&bytes).expect("opens");

    assert_eq!(document.manifest.plugins[0].version, "");
}

#[test]
fn undeclared_mismatched_or_oversized_plugin_assets_are_refused() {
    let state = vec![7u8; 64];
    let hash = sha(&state);
    let other = vec![8u8; 64];
    let stem = "b".repeat(64);
    let refused = |result: Result<Vec<u8>, String>, why: &str| {
        let error = result.expect_err(why);

        assert!(!error.is_empty(), "{why}");
    };

    refused(
        project(
            vec![sound(None)],
            vec![AssetEntry::new(format!("{hash}.state"), state.clone())],
            Vec::new(),
            &[],
        ),
        "a state no sound uses",
    );
    refused(
        project(vec![sound(Some(&hash))], Vec::new(), Vec::new(), &[]),
        "a sound whose state is missing",
    );
    refused(
        project(
            vec![sound(Some(&hash))],
            vec![AssetEntry::new(format!("{hash}.state"), other)],
            Vec::new(),
            &[],
        ),
        "a state that does not match its hash",
    );
    refused(
        project(
            vec![sound(None)],
            Vec::new(),
            vec![AssetEntry::new(format!("{stem}.flac"), flac())],
            &[],
        ),
        "a frozen stem the manifest does not declare",
    );
    refused(
        project(
            vec![sound(None)],
            Vec::new(),
            vec![AssetEntry::new(
                format!("{stem}.flac"),
                b"RIFF0000WAVE".to_vec(),
            )],
            &[&stem],
        ),
        "a frozen stem that is not FLAC",
    );

    let large = vec![1u8; 12 * 1024 * 1024 + 1];
    let large_hash = sha(&large);

    refused(
        project(
            vec![sound(Some(&large_hash))],
            vec![AssetEntry::new(format!("{large_hash}.state"), large)],
            Vec::new(),
            &[],
        ),
        "an oversized state",
    );

    for name in [
        "Tone/warm.json",
        "tone/a/b.json",
        "tone/warm.txt",
        "tone/-warm.json",
    ] {
        let mut entry = sound(None);

        entry.name = name.into();
        refused(project(vec![entry], Vec::new(), Vec::new(), &[]), name);
    }

    let mut unknown = sound(None);

    unknown.bytes = br#"{"pluginId":"org.nodaw.test.tone","pluginVersion":"1","origin":null,"params":{},"stateSha256":null,"gui":true}"#.to_vec();
    refused(
        project(vec![unknown], Vec::new(), Vec::new(), &[]),
        "an unknown plugin sound field",
    );

    let mut bad_param = sound(None);

    bad_param.bytes = br#"{"pluginId":"org.nodaw.test.tone","pluginVersion":"1","origin":null,"params":{"cutoff":1},"stateSha256":null}"#.to_vec();
    refused(
        project(vec![bad_param], Vec::new(), Vec::new(), &[]),
        "a non-numeric parameter id",
    );
}

#[test]
fn a_plugin_sound_with_an_articulation_map_opens_and_a_malformed_map_is_refused() {
    let with = |articulations: &str| {
        let sound = AssetEntry::new(
            "tone/warm.json",
            format!(r#"{{"articulations":{articulations},"origin":null,"params":{{}},"pluginId":"org.nodaw.test.tone","pluginVersion":"1.0.0","stateSha256":null}}"#).into_bytes(),
        );

        project(vec![sound], Vec::new(), Vec::new(), &[])
    };
    let valid = r#"{"articulations":{"palm-mute":{"title":"PM","outputs":[{"type":"note","key":25,"velocity":100,"channel":0,"hold":true},{"type":"cc","controller":32,"value":7,"channel":1},{"type":"route","channel":1}]}},"defaultName":"palm-mute","source":"reabank"}"#;

    assert!(open_project(&with(valid).expect("valid project")).is_ok());

    for malformed in [
        valid.replace(r#""key":25"#, r#""key":300"#),
        valid.replace(r#""channel":1}"#, r#""channel":16}"#),
        valid.replace(r#""defaultName":"palm-mute""#, r#""defaultName":"legato""#),
        valid.replace(r#""type":"route""#, r#""type":"pitch""#),
        valid.replace(r#""source":"reabank""#, r#""source":"somewhere""#),
        valid.replace(r#""palm-mute":{"#, r#""Palm Mute":{"#),
    ] {
        assert!(with(&malformed).is_err(), "{malformed}");
    }
}

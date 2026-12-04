use super::*;
use crate::security::path_guard::PathGuard;
use std::{
    fs,
    path::PathBuf,
    time::{SystemTime, UNIX_EPOCH},
};
fn fixture() -> (PathBuf, PathGuard, WriteProjectRecoveryRequest) {
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let root = std::env::temp_dir().join(format!("nodaw-recovery-{}-{nonce}", std::process::id()));
    fs::create_dir_all(&root).unwrap();
    let guard = PathGuard::new(Some(root.clone()), None);
    let input = WriteProjectRecoveryRequest {
        revision: 3,
        persisted_revision: 1,
        canonical_path: Some("/private/original.nodaw".into()),
        songs: vec![crate::format::container::SongEntry {
            id: "s1".into(),
            score: "song tempo=100".into(),
        }],
        manifest: serde_json::json!({"format":{"id":"nodaw/project","version":3},"project":{"id":"p1","name":"Recovered","createdAt":"2026-10-02","updatedAt":"2026-10-02"},"songs":[{"id":"s1","name":"Song 1","createdAt":"2026-10-02","updatedAt":"2026-10-02"}]}),
        assets: None,
    };
    (root, guard, input)
}
#[test]
fn recovery_round_trips_and_retires_only_persisted_revisions() {
    let (root, guard, input) = fixture();
    write_project_recovery(&guard, &input).unwrap();
    let scan = list_project_recovery(&guard).unwrap();
    assert_eq!(scan.records.len(), 1);
    let opened = open_project_recovery(&guard, "p1").unwrap();
    assert_eq!(opened.meta.revision, 3);
    assert_eq!(opened.project.manifest.project.name, "Recovered");
    assert_eq!(opened.project.songs[0].score, "song tempo=100");
    retire_project_recovery(&guard, "p1", 2).unwrap();
    assert_eq!(list_project_recovery(&guard).unwrap().records.len(), 1);
    retire_project_recovery(&guard, "p1", 3).unwrap();
    assert!(list_project_recovery(&guard).unwrap().records.is_empty());
    fs::remove_dir_all(root).unwrap();
}
#[test]
fn mismatched_identity_and_corrupt_snapshots_are_quarantined() {
    let (root, guard, input) = fixture();
    write_project_recovery(&guard, &input).unwrap();
    let meta_path = root.join("recovery/p1/meta.json");
    let mut meta: serde_json::Value =
        serde_json::from_slice(&fs::read(&meta_path).unwrap()).unwrap();
    meta["projectId"] = "other".into();
    fs::write(meta_path, meta.to_string()).unwrap();
    let scan = list_project_recovery(&guard).unwrap();
    assert!(scan.records.is_empty());
    assert_eq!(scan.diagnostics.len(), 1);
    assert!(!scan.diagnostics[0].contains("/private/"));
    write_project_recovery(&guard, &input).unwrap();
    let meta = open_project_recovery(&guard, "p1").unwrap().meta;
    fs::write(root.join("recovery/p1").join(meta.snapshot_file), b"broken").unwrap();
    let scan = list_project_recovery(&guard).unwrap();
    assert!(scan.records.is_empty());
    assert_eq!(scan.diagnostics.len(), 1);
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn unpublished_snapshot_does_not_replace_the_last_complete_recovery() {
    let (root, guard, input) = fixture();
    let meta = write_project_recovery(&guard, &input).unwrap();
    fs::write(
        root.join("recovery/p1/snapshot-123456789abcdef0.nodaw"),
        b"uncommitted snapshot",
    )
    .unwrap();
    let opened = open_project_recovery(&guard, "p1").unwrap();
    assert_eq!(opened.meta.snapshot_file, meta.snapshot_file);
    assert_eq!(opened.meta.revision, input.revision);
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn recovery_carries_sounds_and_generated_samples() {
    use crate::persistence::project_store::{
        BinaryAssetRequest, ProjectAssetsRequest, TextAssetRequest,
    };
    use base64::Engine as _;

    let (root, guard, mut input) = fixture();
    let wav = b"RIFF\x24\0\0\0WAVEfmt ".to_vec();

    input.assets = Some(ProjectAssetsRequest {
        sounds: vec![TextAssetRequest {
            name: "door-1".into(),
            text: "sample s asset=gen-door-1-0a1b2c3d.wav".into(),
        }],
        samples: vec![
            BinaryAssetRequest {
                name: "gen-door-1-0a1b2c3d.wav".into(),
                base64: base64::engine::general_purpose::STANDARD.encode(&wav),
            },
            BinaryAssetRequest {
                name: "amp-0a1b2c3d-plexi.nam".into(),
                base64: base64::engine::general_purpose::STANDARD
                    .encode(b"\xEF\xBB\xBF\n  {\"architecture\":\"Linear\"}"),
            },
            BinaryAssetRequest {
                name: "cab-0a1b2c3d-v30.wav".into(),
                base64: base64::engine::general_purpose::STANDARD.encode(&wav),
            },
        ],
        pinned: Vec::new(),
        ..Default::default()
    });
    write_project_recovery(&guard, &input).unwrap();

    let opened = open_project_recovery(&guard, "p1").unwrap().project;
    let names: Vec<&str> = opened
        .samples
        .iter()
        .map(|sample| sample.name.as_str())
        .collect();

    assert_eq!(opened.sounds[0].name, "door-1");
    assert!(names.contains(&"amp-0a1b2c3d-plexi.nam") && names.contains(&"cab-0a1b2c3d-v30.wav"));
    let generated = opened
        .samples
        .iter()
        .find(|sample| sample.name == "gen-door-1-0a1b2c3d.wav")
        .unwrap();

    assert_eq!(
        base64::engine::general_purpose::STANDARD
            .decode(&generated.base64)
            .unwrap(),
        wav
    );
    fs::remove_dir_all(root).unwrap();
}

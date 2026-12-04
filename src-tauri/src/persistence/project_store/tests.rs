use super::*;
use crate::filesystem::atomic_write;
use crate::format::container::{write_container, ContainerEntries, SongEntry};
use crate::persistence::document_store::DocumentStoreError;
use std::{
    fs, io,
    path::PathBuf,
    time::{SystemTime, UNIX_EPOCH},
};

fn temp_file() -> PathBuf {
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let dir = std::env::temp_dir().join(format!("nodaw-store-{}-{nonce}", std::process::id()));
    fs::create_dir_all(&dir).unwrap();
    dir.join("project.nodaw")
}
fn songs() -> Vec<SongEntry> {
    vec![SongEntry {
        id: "s1".into(),
        score: String::new(),
    }]
}
fn manifest() -> serde_json::Value {
    serde_json::json!({
        "format": {"id": "nodaw/project", "version": 3},
        "project": {"id": "p1", "name": "Album", "createdAt": "2026-10-02", "updatedAt": "2026-10-02"},
        "songs": [{"id": "s1", "name": "Song 1", "createdAt": "2026-10-02", "updatedAt": "2026-10-02"}]
    })
}
fn request(path: &std::path::Path) -> SaveProjectRequest {
    SaveProjectRequest {
        path: path.to_string_lossy().into_owned(),
        revision: 7,
        expected_fingerprint: None,
        assets: None,
        songs: songs(),
        manifest: manifest(),
    }
}
#[test]
fn pinned_assets_survive_save_and_reopen() {
    use crate::format::container::read_asset;
    use base64::Engine as _;
    let path = temp_file();
    let wav = b"RIFF\x00\x00\x00\x00WAVE".to_vec();
    let mut pinned_request = request(&path);
    pinned_request.manifest["engine"] = "0.1.0".into();
    pinned_request.manifest["pinned"] = serde_json::json!([{"entry": "song.wav", "scope": "song", "revision": 7, "gen": 1, "engine": "0.1.0", "createdAt": "2026-10-02"}]);
    pinned_request.assets = Some(ProjectAssetsRequest {
        sounds: vec![TextAssetRequest {
            name: "x.sfz".into(),
            text: "<region>".into(),
        }],
        samples: vec![],
        pinned: vec![BinaryAssetRequest {
            name: "song.wav".into(),
            base64: base64::engine::general_purpose::STANDARD.encode(&wav),
        }],
        ..Default::default()
    });
    save_project_file(
        &path,
        &pinned_request,
        &atomic_write,
        &super::NoFrozenStems,
        &super::NoWorkspaceFiles,
    )
    .unwrap();

    let reopened = open_project_file(&path).unwrap();
    assert_eq!(reopened.project.manifest.pinned.len(), 1);
    assert_eq!(reopened.project.sounds.len(), 1);
    assert_eq!(reopened.project.sounds[0].name, "x.sfz");
    assert_eq!(reopened.project.sounds[0].text, "<region>");
    let bytes = fs::read(&path).unwrap();
    assert_eq!(read_asset(&bytes, "pinned/song.wav").unwrap(), wav);
    assert_eq!(read_asset(&bytes, "sounds/x.sfz").unwrap(), b"<region>");
    fs::remove_dir_all(path.parent().unwrap()).unwrap();
}

#[test]
fn reference_recordings_survive_save_and_reopen() {
    use base64::Engine as _;
    let path = temp_file();
    let mp3 = b"ID3\x04\x00\x00\x00\x00\x00\x00reference".to_vec();
    let mut save = request(&path);
    save.assets = Some(ProjectAssetsRequest {
        sounds: vec![],
        samples: vec![BinaryAssetRequest {
            name: "reference-1a2b3c4d.mp3".into(),
            base64: base64::engine::general_purpose::STANDARD.encode(&mp3),
        }],
        pinned: vec![],
        ..Default::default()
    });
    save_project_file(
        &path,
        &save,
        &atomic_write,
        &super::NoFrozenStems,
        &super::NoWorkspaceFiles,
    )
    .unwrap();

    let reopened = open_project_file(&path).unwrap();
    assert_eq!(reopened.project.samples.len(), 1);
    assert_eq!(reopened.project.samples[0].name, "reference-1a2b3c4d.mp3");
    assert_eq!(
        base64::engine::general_purpose::STANDARD
            .decode(&reopened.project.samples[0].base64)
            .unwrap(),
        mp3
    );
    fs::remove_dir_all(path.parent().unwrap()).unwrap();
}

#[test]
fn amp_captures_and_cabinet_irs_survive_save_and_reopen() {
    use base64::Engine as _;
    let path = temp_file();
    let capture = b"{\"version\":\"0.5.4\",\"architecture\":\"Linear\"}".to_vec();
    let ir = b"RIFF\x24\0\0\0WAVEfmt ".to_vec();
    let encode = |bytes: &[u8]| base64::engine::general_purpose::STANDARD.encode(bytes);
    let mut save = request(&path);
    save.assets = Some(ProjectAssetsRequest {
        sounds: vec![],
        samples: vec![
            BinaryAssetRequest {
                name: "amp-0a1b2c3d-plexi.nam".into(),
                base64: encode(&capture),
            },
            BinaryAssetRequest {
                name: "cab-0a1b2c3d-v30.wav".into(),
                base64: encode(&ir),
            },
        ],
        pinned: vec![],
        ..Default::default()
    });
    save_project_file(
        &path,
        &save,
        &atomic_write,
        &super::NoFrozenStems,
        &super::NoWorkspaceFiles,
    )
    .unwrap();

    let reopened = open_project_file(&path).unwrap();
    let mut names: Vec<&str> = reopened
        .project
        .samples
        .iter()
        .map(|sample| sample.name.as_str())
        .collect();

    names.sort_unstable();
    assert_eq!(
        names,
        vec!["amp-0a1b2c3d-plexi.nam", "cab-0a1b2c3d-v30.wav"]
    );

    let mut broken = request(&path);

    broken.assets = Some(ProjectAssetsRequest {
        samples: vec![BinaryAssetRequest {
            name: "amp-0a1b2c3d-plexi.nam".into(),
            base64: encode(b"RIFF....WAVE"),
        }],
        ..Default::default()
    });
    assert!(save_project_file(
        &path,
        &broken,
        &atomic_write,
        &super::NoFrozenStems,
        &super::NoWorkspaceFiles
    )
    .is_err());
    fs::remove_dir_all(path.parent().unwrap()).unwrap();
}

#[test]
fn saves_and_opens_a_validated_project_with_revision_and_fingerprint() {
    let path = temp_file();
    let saved = save_project_file(
        &path,
        &request(&path),
        &atomic_write,
        &super::NoFrozenStems,
        &super::NoWorkspaceFiles,
    )
    .unwrap();
    let opened = open_project_file(&path).unwrap();
    assert_eq!(saved.revision, 7);
    assert_eq!(saved.fingerprint.sha256, opened.fingerprint.sha256);
    assert_eq!(opened.project.manifest.project.id, "p1");
    assert_eq!(opened.project.songs, songs());
    fs::remove_dir_all(path.parent().unwrap()).unwrap();
}
#[test]
fn failed_commit_keeps_canonical_bytes_and_rejects_malformed_payload_before_commit() {
    let path = temp_file();
    save_project_file(
        &path,
        &request(&path),
        &atomic_write,
        &super::NoFrozenStems,
        &super::NoWorkspaceFiles,
    )
    .unwrap();
    let before = fs::read(&path).unwrap();
    let failed =
        |_path: &std::path::Path, _bytes: &[u8]| Err(io::Error::from(io::ErrorKind::StorageFull));
    assert!(matches!(
        save_project_file(
            &path,
            &request(&path),
            &failed,
            &super::NoFrozenStems,
            &super::NoWorkspaceFiles
        ),
        Err(DocumentStoreError::SaveIo { .. })
    ));
    let mut bad = request(&path);
    bad.songs[0].score = "x".repeat(200_001);
    let must_not_run = |_path: &std::path::Path, _bytes: &[u8]| -> io::Result<()> {
        panic!("invalid payload reached commit")
    };
    assert!(save_project_file(
        &path,
        &bad,
        &must_not_run,
        &super::NoFrozenStems,
        &super::NoWorkspaceFiles
    )
    .is_err());
    assert_eq!(fs::read(&path).unwrap(), before);
    fs::remove_dir_all(path.parent().unwrap()).unwrap();
}
#[test]
fn conflicts_and_disappearing_targets_do_not_overwrite_other_content() {
    let path = temp_file();
    let mut save = request(&path);
    let saved = save_project_file(
        &path,
        &save,
        &atomic_write,
        &super::NoFrozenStems,
        &super::NoWorkspaceFiles,
    )
    .unwrap();
    save.expected_fingerprint = Some(saved.fingerprint);
    let mut external = request(&path);
    external.manifest["project"]["name"] = "External edit".into();
    save_project_file(
        &path,
        &external,
        &atomic_write,
        &super::NoFrozenStems,
        &super::NoWorkspaceFiles,
    )
    .unwrap();
    let bytes = fs::read(&path).unwrap();
    assert!(matches!(
        save_project_file(
            &path,
            &save,
            &atomic_write,
            &super::NoFrozenStems,
            &super::NoWorkspaceFiles
        ),
        Err(DocumentStoreError::ExternalConflict { .. })
    ));
    assert_eq!(fs::read(&path).unwrap(), bytes);
    fs::remove_file(&path).unwrap();
    assert!(matches!(
        save_project_file(
            &path,
            &save,
            &atomic_write,
            &super::NoFrozenStems,
            &super::NoWorkspaceFiles
        ),
        Err(DocumentStoreError::TargetMissing { .. })
    ));
    assert!(!path.exists());
    fs::remove_dir_all(path.parent().unwrap()).unwrap();
}
#[test]
fn refuses_future_and_unrecognized_files_even_without_a_fingerprint() {
    let path = temp_file();
    let mut manifest = request(&path).manifest;
    manifest["format"]["version"] =
        (crate::format::project::manifest::PROJECT_FORMAT_VERSION + 1).into();
    let bytes = write_container(&ContainerEntries {
        manifest: manifest.to_string(),
        songs: songs(),
        ..ContainerEntries::default()
    })
    .unwrap();
    fs::write(&path, &bytes).unwrap();
    assert!(matches!(
        save_project_file(
            &path,
            &request(&path),
            &atomic_write,
            &super::NoFrozenStems,
            &super::NoWorkspaceFiles
        ),
        Err(DocumentStoreError::SelfValidation { .. })
    ));
    assert_eq!(fs::read(&path).unwrap(), bytes);
    fs::write(&path, b"not a known archive").unwrap();
    assert!(save_project_file(
        &path,
        &request(&path),
        &atomic_write,
        &super::NoFrozenStems,
        &super::NoWorkspaceFiles
    )
    .is_err());
    fs::remove_dir_all(path.parent().unwrap()).unwrap();
}

#[test]
fn workspace_files_survive_save_and_reopen() {
    use crate::format::container::read_asset;
    use crate::persistence::workspace_files::{WorkspaceBlobs, WorkspaceFileStore};
    let path = temp_file();
    let here = WorkspaceFileStore::new(&path.with_file_name("store-here"));
    let stored = here.import("brief.md", b"# Brief\nCalm lo-fi.\n").unwrap();
    let entry = format!("files/{}.md", stored.sha256);
    let mut save = request(&path);
    save.manifest["files"] = serde_json::json!([{
        "id": "f1", "name": "brief.md", "type": "text/markdown", "size": stored.size, "sha256": stored.sha256, "addedAt": "2026-10-10"
    }]);

    save_project_file(&path, &save, &atomic_write, &super::NoFrozenStems, &here).unwrap();
    assert_eq!(
        read_asset(&fs::read(&path).unwrap(), &entry).unwrap(),
        b"# Brief\nCalm lo-fi.\n"
    );

    save_project_file(
        &path,
        &save,
        &atomic_write,
        &super::NoFrozenStems,
        &super::NoWorkspaceFiles,
    )
    .unwrap();
    assert_eq!(
        read_asset(&fs::read(&path).unwrap(), &entry).unwrap(),
        b"# Brief\nCalm lo-fi.\n"
    );

    let there = WorkspaceFileStore::new(&path.with_file_name("store-there"));
    let reopened = open_project_file_with(&path, &super::NoFrozenStems, &there).unwrap();
    assert_eq!(reopened.project.manifest.files.len(), 1);
    assert_eq!(
        there.read(&stored.sha256).unwrap(),
        b"# Brief\nCalm lo-fi.\n"
    );
    fs::remove_dir_all(path.parent().unwrap()).unwrap();
}

#[test]
fn take_analyses_survive_save_and_reopen() {
    use crate::format::container::read_asset;
    use crate::persistence::workspace_files::{WorkspaceBlobs, WorkspaceFileStore};
    use nodaw_models::music::PIPELINE_VERSION;

    let path = temp_file();
    let here = WorkspaceFileStore::new(&path.with_file_name("store-here"));
    let mut wav = b"RIFF".to_vec();

    wav.extend_from_slice(&16u32.to_le_bytes());
    wav.extend_from_slice(b"WAVEdata\0\0\0\0\0\0\0\0");

    let stored = here.import("take.wav", &wav).unwrap();
    let analysis = super::tests_support::analysis_json(&stored.sha256);
    let entry = format!("files/{}.analysis.json", stored.sha256);
    let mut save = request(&path);

    here.put_analysis(&stored.sha256, analysis.as_bytes())
        .unwrap();
    save.manifest["files"] = serde_json::json!([{
        "id": "f1", "name": "take.wav", "type": "audio/wav", "size": stored.size, "sha256": stored.sha256, "addedAt": "2026-10-10"
    }]);

    save_project_file(&path, &save, &atomic_write, &super::NoFrozenStems, &here).unwrap();
    assert_eq!(
        read_asset(&fs::read(&path).unwrap(), &entry).unwrap(),
        analysis.as_bytes()
    );

    let there = WorkspaceFileStore::new(&path.with_file_name("store-there"));
    let reopened = open_project_file_with(&path, &super::NoFrozenStems, &there).unwrap();

    assert_eq!(
        reopened.project.manifest.files[0]
            .analysis
            .map(|analysis| analysis.version),
        Some(PIPELINE_VERSION)
    );
    assert_eq!(there.analysis(&stored.sha256), Some(analysis.into_bytes()));
    fs::remove_dir_all(path.parent().unwrap()).unwrap();
}

#[test]
fn played_take_stems_survive_save_and_reopen() {
    use crate::format::container::read_asset;
    use crate::persistence::workspace_files::{WorkspaceBlobs, WorkspaceFileStore};

    let path = temp_file();
    let here = WorkspaceFileStore::new(&path.with_file_name("store-here"));
    let mut wav = b"RIFF".to_vec();

    wav.extend_from_slice(&16u32.to_le_bytes());
    wav.extend_from_slice(b"WAVEdata\0\0\0\0\0\0\0\0");

    let stored = here.import("take.wav", &wav).unwrap();
    let clean = b"fLaC clean vocal".to_vec();
    let region = nodaw_models::music::analysis::CleanVocalRegion {
        start: 1.0,
        end: 9.0,
        sha256: crate::format::workspace_files::sha256_hex(&clean),
        model: "vocal-separation/mel-roformer@kim-1/1".into(),
    };
    let unused = nodaw_models::music::analysis::CleanVocalRegion {
        start: 15.0,
        end: 25.0,
        sha256: crate::format::workspace_files::sha256_hex(b"fLaC unused region"),
        model: region.model.clone(),
    };
    let unused_file = crate::models::clean_vocal_file_name(&unused);
    let file = crate::models::clean_vocal_file_name(&region);
    let mut analysis: serde_json::Value =
        serde_json::from_str(&super::tests_support::analysis_json(&stored.sha256)).unwrap();

    analysis["durationSeconds"] = 30.0.into();
    analysis["stems"]["vocals"] = "a".repeat(64).into();
    analysis["stems"]["vocalsClean"] = serde_json::to_value(vec![&region, &unused]).unwrap();
    here.put_analysis(&stored.sha256, analysis.to_string().as_bytes())
        .unwrap();
    here.put_stem(&stored.sha256, &unused_file, b"fLaC unused region")
        .unwrap();

    let mut save = request(&path);

    save.manifest["files"] = serde_json::json!([{
        "id": "f1", "name": "take.wav", "type": "audio/wav", "size": stored.size, "sha256": stored.sha256, "addedAt": "2026-10-10"
    }]);
    save.assets = Some(super::ProjectAssetsRequest {
        takes: vec![super::TakeStemAssetRequest {
            sha256: stored.sha256.clone(),
            stem: "vocals".into(),
            file: file.clone(),
            source_sha256: region.sha256.clone(),
        }],
        ..Default::default()
    });

    let entry = format!("samples/take-{}-{file}", &stored.sha256[..8]);

    save_project_file(&path, &save, &atomic_write, &super::NoFrozenStems, &here).unwrap();
    assert!(
        read_asset(&fs::read(&path).unwrap(), &entry).is_err(),
        "an unrelated usable clean region never stands in for a missing selected source"
    );
    here.put_stem(&stored.sha256, &file, &clean).unwrap();
    save_project_file(&path, &save, &atomic_write, &super::NoFrozenStems, &here).unwrap();

    assert_eq!(
        read_asset(&fs::read(&path).unwrap(), &entry).unwrap(),
        clean
    );

    assert!(
        read_asset(
            &fs::read(&path).unwrap(),
            &format!("samples/take-{}-{unused_file}", &stored.sha256[..8])
        )
        .is_err(),
        "a clean region no clip plays stays out of the project"
    );

    save_project_file(
        &path,
        &save,
        &atomic_write,
        &super::NoFrozenStems,
        &super::NoWorkspaceFiles,
    )
    .unwrap();
    assert_eq!(
        read_asset(&fs::read(&path).unwrap(), &entry).unwrap(),
        clean
    );

    let there = WorkspaceFileStore::new(&path.with_file_name("store-there"));
    let reopened = open_project_file_with(&path, &super::NoFrozenStems, &there).unwrap();

    assert!(reopened.project.samples.is_empty());
    assert_eq!(there.stem(&stored.sha256, &file), Some(clean));

    save.assets = Some(super::ProjectAssetsRequest::default());
    save_project_file(&path, &save, &atomic_write, &super::NoFrozenStems, &there).unwrap();
    assert!(read_asset(&fs::read(&path).unwrap(), &entry).is_err());

    save.assets = Some(super::ProjectAssetsRequest {
        takes: vec![super::TakeStemAssetRequest {
            sha256: "b".repeat(64),
            stem: "vocals".into(),
            file: "vocals.flac".into(),
            source_sha256: "a".repeat(64),
        }],
        ..Default::default()
    });
    assert!(
        save_project_file(&path, &save, &atomic_write, &super::NoFrozenStems, &here).is_err(),
        "a stem of a file the project does not hold is refused"
    );
    fs::remove_dir_all(path.parent().unwrap()).unwrap();
}

#[test]
fn a_played_stem_found_nowhere_does_not_fail_the_save() {
    use crate::persistence::workspace_files::{WorkspaceBlobs, WorkspaceFileStore};

    let path = temp_file();
    let here = WorkspaceFileStore::new(&path.with_file_name("store-lost"));
    let mut wav = b"RIFF".to_vec();

    wav.extend_from_slice(&16u32.to_le_bytes());
    wav.extend_from_slice(b"WAVEdata\0\0\0\0\0\0\0\0");

    let stored = here.import("take.wav", &wav).unwrap();

    here.put_analysis(
        &stored.sha256,
        super::tests_support::analysis_json(&stored.sha256).as_bytes(),
    )
    .unwrap();

    let mut save = request(&path);

    save.manifest["files"] = serde_json::json!([{
        "id": "f1", "name": "take.wav", "type": "audio/wav", "size": stored.size, "sha256": stored.sha256, "addedAt": "2026-10-10"
    }]);
    save.assets = Some(super::ProjectAssetsRequest {
        takes: vec![super::TakeStemAssetRequest {
            sha256: stored.sha256.clone(),
            stem: "drums".into(),
            file: "drums.flac".into(),
            source_sha256: "a".repeat(64),
        }],
        ..Default::default()
    });

    save_project_file(&path, &save, &atomic_write, &super::NoFrozenStems, &here)
        .expect("the save leaves the lost stem out");

    let bytes = fs::read(&path).unwrap();

    assert!(
        crate::format::container::read_asset(
            &bytes,
            &format!(
                "{}{}",
                crate::format::container::SAMPLES_PREFIX,
                crate::format::workspace_files::take_stem_sample(&stored.sha256, "drums.flac")
            )
        )
        .is_err(),
        "nothing is written for the lost stem"
    );
    fs::remove_dir_all(path.parent().unwrap()).unwrap();
}

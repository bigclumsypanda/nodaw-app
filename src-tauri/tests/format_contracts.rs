use nodaw_lib::format::{
    container::{
        read_asset, read_container, write_container, AssetDescriptor, AssetEntry, ContainerEntries,
        SongEntry,
    },
    project::{open::open_project, write::write_project, PROJECT_FORMAT_VERSION},
    workspace_files::sha256_hex,
};
use std::io::{Cursor, Write};

const SONG: &str = r#"{"id":"s1","name":"Song 1","createdAt":"2026-10-02T00:00:00Z","updatedAt":"2026-10-02T00:00:00Z"}"#;

fn manifest_with_songs(songs: &[&str]) -> String {
    format!(
        r#"{{"format":{{"id":"nodaw/project","version":3}},"project":{{"id":"p1","name":"Album","createdAt":"2026-10-02T00:00:00Z","updatedAt":"2026-10-02T00:00:00Z"}},"songs":[{}]}}"#,
        songs.join(",")
    )
}

fn manifest() -> String {
    manifest_with_songs(&[SONG])
}

fn manifest_with_pinned(entry: &str) -> String {
    manifest().replacen(
        r#""songs":"#,
        &format!(r#""engine":"0.1.0","pinned":[{{"entry":"{entry}","scope":"song","revision":7,"gen":1,"engine":"0.1.0","createdAt":"2026-10-02T00:00:00Z"}}],"songs":"#),
        1,
    )
}

fn song(id: &str, score: &str) -> SongEntry {
    SongEntry {
        id: id.into(),
        score: score.into(),
    }
}

fn wav_bytes() -> Vec<u8> {
    let mut bytes = b"RIFF".to_vec();
    bytes.extend_from_slice(&[0, 0, 0, 0]);
    bytes.extend_from_slice(b"WAVE");
    bytes
}

fn flac_bytes() -> Vec<u8> {
    let mut bytes = b"fLaC".to_vec();
    bytes.extend_from_slice(&[0, 0, 0, 34]);
    bytes
}

#[test]
fn deterministic_round_trip_and_empty_score() {
    let a = write_project(&manifest(), &[song("s1", "")]).unwrap();
    assert_eq!(a, write_project(&manifest(), &[song("s1", "")]).unwrap());
    assert_eq!(open_project(&a).unwrap().manifest.project.id, "p1");
    let tempo = write_project(&manifest(), &[song("s1", "song tempo=120")]).unwrap();
    assert_eq!(
        open_project(&tempo).unwrap().songs,
        vec![song("s1", "song tempo=120")]
    );
    assert!(write_project(&manifest(), &[song("s1", &"x".repeat(200_001))]).is_err());
}

#[test]
fn songs_open_in_the_manifest_order_with_their_scores() {
    let second = SONG.replace("\"s1\"", "\"s2\"").replace("Song 1", "Battle");
    let manifest = manifest_with_songs(&[&second, SONG]);
    let bytes = write_project(
        &manifest,
        &[song("s1", "song tempo=90"), song("s2", "song tempo=140")],
    )
    .unwrap();
    let opened = open_project(&bytes).unwrap();

    assert_eq!(opened.manifest.format.version, PROJECT_FORMAT_VERSION);
    assert_eq!(opened.manifest.songs[0].name, "Battle");
    assert_eq!(
        opened.songs,
        vec![song("s2", "song tempo=140"), song("s1", "song tempo=90")]
    );
    assert!(opened.sounds.is_empty() && opened.samples.is_empty() && opened.pinned.is_empty());
}

#[test]
fn every_declared_song_has_exactly_one_score() {
    let second = SONG.replace("\"s1\"", "\"s2\"").replace("Song 1", "Battle");
    let two = manifest_with_songs(&[SONG, &second]);
    let duplicate = manifest_with_songs(&[SONG, SONG]);
    let unnamed = manifest_with_songs(&[&SONG.replace("Song 1", " ")]);
    let bad_id = manifest_with_songs(&[&SONG.replace("\"s1\"", "\"S1\"")]);

    for (manifest, songs) in [
        (two.as_str(), vec![song("s1", "")]),
        (manifest().as_str(), vec![song("s1", ""), song("s9", "")]),
        (duplicate.as_str(), vec![song("s1", "")]),
        (manifest_with_songs(&[]).as_str(), vec![song("s1", "")]),
        (unnamed.as_str(), vec![song("s1", "")]),
        (bad_id.as_str(), vec![song("s1", "")]),
    ] {
        let bytes = write_container(&ContainerEntries {
            manifest: manifest.to_string(),
            songs,
            ..ContainerEntries::default()
        })
        .unwrap();
        assert!(open_project(&bytes).is_err(), "{manifest}");
    }
}

#[test]
fn round_trips_assets_with_signature_checks() {
    let entries = ContainerEntries {
        manifest: manifest(),
        songs: vec![song("s1", "song tempo=120")],
        sounds: vec![AssetEntry::new(
            "warm pad.sfz",
            b"<region> sample=x.wav".to_vec(),
        )],
        samples: vec![
            AssetEntry::new("piano.wav", wav_bytes()),
            AssetEntry::new("flute.flac", flac_bytes()),
        ],
        pinned: vec![AssetEntry::new("song.wav", wav_bytes())],
        ..ContainerEntries::default()
    };
    let manifest = manifest_with_pinned("song.wav");
    let entries = ContainerEntries {
        manifest,
        ..entries
    };
    let bytes = write_container(&entries).unwrap();
    assert_eq!(bytes, write_container(&entries).unwrap());
    let opened = open_project(&bytes).unwrap();
    assert_eq!(
        opened.sounds,
        vec![AssetDescriptor {
            name: "warm pad.sfz".into(),
            size: 21
        }]
    );
    assert_eq!(
        opened.samples,
        vec![
            AssetDescriptor {
                name: "flute.flac".into(),
                size: 8
            },
            AssetDescriptor {
                name: "piano.wav".into(),
                size: 12
            }
        ]
    );
    assert_eq!(
        opened.pinned,
        vec![AssetDescriptor {
            name: "song.wav".into(),
            size: 12
        }]
    );
    assert_eq!(opened.manifest.pinned.len(), 1);
    assert_eq!(
        read_asset(&bytes, "sounds/warm pad.sfz").unwrap(),
        b"<region> sample=x.wav"
    );
    assert_eq!(
        read_asset(&bytes, "samples/piano.wav").unwrap(),
        wav_bytes()
    );
    assert_eq!(
        read_asset(&bytes, "samples/flute.flac").unwrap(),
        flac_bytes()
    );
    assert_eq!(read_asset(&bytes, "pinned/song.wav").unwrap(), wav_bytes());
}

#[test]
fn rejects_unsafe_assets_bad_signatures_and_orphan_pinned_entries() {
    for name in [
        "sounds/../evil",
        "samples/sub/dir.wav",
        "samples/.hidden.wav",
        "samples/piano.mp3",
        "pinned/render.flac",
        "pinned/..wav",
    ] {
        let bytes = raw(&[("manifest.json", manifest().as_bytes()), (name, b"")]);
        assert!(read_container(&bytes).is_err(), "{name}");
    }

    let bad_sample = raw(&[
        ("manifest.json", manifest().as_bytes()),
        ("samples/piano.wav", b"not really a wav"),
    ]);
    assert!(read_container(&bad_sample).is_err());
    let bad_pinned = raw(&[
        ("manifest.json", manifest_with_pinned("song.wav").as_bytes()),
        ("pinned/song.wav", b"not really a wav"),
    ]);
    assert!(read_container(&bad_pinned).is_err());

    let missing_bytes = write_container(&ContainerEntries {
        manifest: manifest_with_pinned("song.wav"),
        songs: vec![song("s1", "")],
        ..ContainerEntries::default()
    })
    .unwrap();
    assert!(open_project(&missing_bytes).is_err());
    let orphan_bytes = write_container(&ContainerEntries {
        manifest: manifest(),
        songs: vec![song("s1", "")],
        pinned: vec![AssetEntry::new("song.wav", wav_bytes())],
        ..ContainerEntries::default()
    })
    .unwrap();
    assert!(open_project(&orphan_bytes).is_err());
}

fn raw(entries: &[(&str, &[u8])]) -> Vec<u8> {
    let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
    for (name, bytes) in entries {
        zip.start_file(*name, zip::write::SimpleFileOptions::default())
            .unwrap();
        zip.write_all(bytes).unwrap();
    }
    zip.finish().unwrap().into_inner()
}

#[test]
fn rejects_traversal_unknown_entries_and_missing_songs() {
    for name in [
        "../songs/s1.nds",
        "/songs/s1.nds",
        r"C:\songs\s1.nds",
        "score.nds",
        "songs/S1.nds",
        "songs/s1.txt",
        "songs/a/s1.nds",
        "artwork.svg",
        "agent/token",
    ] {
        let bytes = raw(&[("manifest.json", manifest().as_bytes()), (name, b"")]);
        assert!(read_container(&bytes).is_err(), "{name}");
    }
    assert!(read_container(&raw(&[("manifest.json", manifest().as_bytes())])).is_err());
}

#[test]
fn rejects_other_formats_older_and_future_versions() {
    for text in [
        manifest().replace("nodaw/project", "nosvg/project"),
        manifest().replace("\"version\":3", "\"version\":2"),
        manifest().replace("\"version\":3", "\"version\":4"),
        manifest().replace("\"version\":3", "\"version\":0"),
    ] {
        let bytes = write_container(&ContainerEntries {
            manifest: text,
            songs: vec![song("s1", "")],
            ..ContainerEntries::default()
        })
        .unwrap();
        assert!(open_project(&bytes).is_err());
    }
}

#[test]
fn rejects_duplicate_names_truncation_and_declared_oversize() {
    use nodaw_lib::format::{error::OpenError, MAX_TEXT_ENTRY_BYTES};
    let mut duplicate = raw(&[("songs/s1.nds", b""), ("songs/s2.nds", b"")]);
    let offsets: Vec<_> = duplicate
        .windows(12)
        .enumerate()
        .filter_map(|(i, value)| (value == b"songs/s2.nds").then_some(i))
        .collect();
    for offset in offsets {
        duplicate[offset..offset + 12].copy_from_slice(b"songs/s1.nds");
    }
    assert!(matches!(
        read_container(&duplicate),
        Err(OpenError::InvalidArchive { .. })
    ));
    let mut oversized = raw(&[
        ("manifest.json", manifest().as_bytes()),
        ("songs/s1.nds", b""),
    ]);
    let central = oversized
        .windows(4)
        .position(|bytes| bytes == b"PK\x01\x02")
        .unwrap();
    oversized[central + 24..central + 28]
        .copy_from_slice(&((MAX_TEXT_ENTRY_BYTES + 1) as u32).to_le_bytes());
    assert!(matches!(
        read_container(&oversized),
        Err(OpenError::InvalidArchive { .. })
    ));
    let valid = write_project(&manifest(), &[song("s1", "")]).unwrap();
    assert!(matches!(
        read_container(&valid[..valid.len() - 10]),
        Err(OpenError::InvalidArchive { .. })
    ));
}

fn manifest_with_file(name: &str, media: &str, bytes: &[u8]) -> String {
    manifest().replacen(
        r#""songs":"#,
        &format!(
            r#""files":[{{"id":"f1","name":"{name}","type":"{media}","size":{},"sha256":"{}","addedAt":"2026-10-10T00:00:00Z"}}],"songs":"#,
            bytes.len(),
            sha256_hex(bytes)
        ),
        1,
    )
}

#[test]
fn workspace_files_are_content_addressed_typed_and_declared() {
    let png = b"\x89PNG\r\n\x1a\nmood board".to_vec();
    let hash = sha256_hex(&png);
    let entries = ContainerEntries {
        manifest: manifest_with_file("mood board.png", "image/png", &png),
        songs: vec![song("s1", "")],
        files: vec![AssetEntry::new(format!("{hash}.png"), png.clone())],
        ..ContainerEntries::default()
    };
    let bytes = write_container(&entries).unwrap();
    assert_eq!(open_project(&bytes).unwrap().manifest.files.len(), 1);
    assert_eq!(
        read_asset(&bytes, &format!("files/{hash}.png")).unwrap(),
        png
    );

    let declared_only = write_container(&ContainerEntries {
        files: vec![],
        ..entries.clone()
    })
    .unwrap();
    assert!(open_project(&declared_only).is_ok());

    let wrong_hash = raw(&[
        ("manifest.json", entries.manifest.as_bytes()),
        ("songs/s1.nds", b""),
        (&format!("files/{}.png", "0".repeat(64)), &png),
    ]);
    assert!(read_container(&wrong_hash).is_err());
    let text = b"not a picture".to_vec();
    let wrong_type = raw(&[
        ("manifest.json", entries.manifest.as_bytes()),
        ("songs/s1.nds", b""),
        (&format!("files/{}.png", sha256_hex(&text)), &text),
    ]);
    assert!(read_container(&wrong_type).is_err());
    let undeclared = write_container(&ContainerEntries {
        manifest: manifest(),
        ..entries
    })
    .unwrap();
    assert!(open_project(&undeclared).is_err());
}

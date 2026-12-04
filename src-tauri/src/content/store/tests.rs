use std::fs;
use std::path::{Path, PathBuf};

use sha2::{Digest, Sha256};

use super::*;
use crate::content::manifest::{PACK_FORMAT_ID, PACK_FORMAT_VERSION};

fn unique_dir(tag: &str) -> PathBuf {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or_default();

    std::env::temp_dir().join(format!(
        "nodaw-content-{tag}-{}-{nanos}",
        std::process::id()
    ))
}

fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();

    hasher.update(bytes);

    format!("{:x}", hasher.finalize())
}

fn rewrite_file(pack: &Path, relative: &str, bytes: &[u8]) {
    fs::write(pack.join(relative), bytes).expect("rewrite");
    let manifest_path = pack.join(PACK_MANIFEST_FILE);
    let mut manifest: serde_json::Value =
        serde_json::from_str(&fs::read_to_string(&manifest_path).expect("manifest")).expect("json");

    for file in manifest["files"].as_array_mut().expect("files") {
        if file["path"] == relative {
            file["bytes"] = serde_json::json!(bytes.len());
            file["sha256"] = serde_json::json!(sha256_hex(bytes));
        }
    }

    fs::write(
        &manifest_path,
        serde_json::to_string(&manifest).expect("json"),
    )
    .expect("manifest write");
}

fn build_pack(root: &Path, id: &str, licence: &str) -> PathBuf {
    let pack = root.join(id);
    let samples = pack.join("samples");

    fs::create_dir_all(&samples).expect("pack dirs");

    let sfz = b"<region> sample=samples/a.wav\n";
    let wav = b"RIFF0000WAVE";

    fs::write(pack.join("a.sfz"), sfz).expect("sfz");
    fs::write(samples.join("a.wav"), wav).expect("wav");

    let manifest = serde_json::json!({
        "format": { "id": PACK_FORMAT_ID, "version": PACK_FORMAT_VERSION },
        "id": id,
        "name": "Test Pack",
        "version": "1.0.0",
        "license": { "id": licence, "author": "Tester", "source": "https://example.com/pack" },
        "files": [
            { "path": "a.sfz", "sha256": sha256_hex(sfz), "bytes": sfz.len() },
            { "path": "samples/a.wav", "sha256": sha256_hex(wav), "bytes": wav.len() }
        ],
        "instruments": [
            {
                "id": format!("{id}/test"),
                "name": "Test",
                "path": "a.sfz",
                "roles": ["keys"],
                "tags": ["test"],
                "description": "A test instrument."
            }
        ]
    });

    fs::write(
        pack.join(PACK_MANIFEST_FILE),
        serde_json::to_string_pretty(&manifest).expect("manifest json"),
    )
    .expect("manifest");

    pack
}

#[test]
fn install_lists_verifies_removes_and_reinstalls() {
    let root = unique_dir("store");
    let source = unique_dir("source");
    let pack = build_pack(&source, "test-pack", "CC0-1.0");
    let store = ContentStore::new(root.join("content"));

    assert!(store.list().expect("empty list").is_empty());

    let installed = store.install(&pack).expect("install");

    assert_eq!(installed.id, "test-pack");
    assert_eq!(installed.version, "1.0.0");
    assert!(installed.error.is_none());
    assert_eq!(installed.file_count, 2);
    assert!(installed.hash.len() == 64);

    let listed = store.list().expect("list");

    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].hash, installed.hash);

    fs::write(
        root.join("content/test-pack/samples/a.wav"),
        b"tampered-bytes",
    )
    .expect("tamper");

    let verify = store.verify("test-pack").expect("verify");

    assert!(!verify.valid);
    assert_eq!(verify.issues[0].state, "size");

    store.install(&pack).expect("reinstall");

    assert!(store.verify("test-pack").expect("verify").valid);

    let upgraded = build_pack(&source, "test-pack", "CC0-1.0");
    let mut manifest: serde_json::Value =
        serde_json::from_str(&fs::read_to_string(upgraded.join(PACK_MANIFEST_FILE)).expect("read"))
            .expect("parse");

    manifest["version"] = serde_json::json!("1.0.1");

    fs::write(
        upgraded.join(PACK_MANIFEST_FILE),
        serde_json::to_string(&manifest).expect("json"),
    )
    .expect("write");

    let installed = store.install(&upgraded).expect("upgrade");

    assert_eq!(installed.version, "1.0.1");
    assert_eq!(store.list().expect("list").len(), 1);

    store.remove("test-pack").expect("remove");

    assert!(store.list().expect("list").is_empty());
    assert!(store.verify("test-pack").is_err());

    store.install(&pack).expect("reinstall after remove");
    assert!(store.verify("test-pack").expect("verify").valid);

    let _ = fs::remove_dir_all(&root);
    let _ = fs::remove_dir_all(&source);
}

#[test]
fn install_rejects_hash_mismatch_and_bad_manifests() {
    let root = unique_dir("reject");
    let source = unique_dir("reject-source");
    let pack = build_pack(&source, "test-pack", "CC0-1.0");
    let store = ContentStore::new(root.join("content"));

    fs::write(pack.join("samples/a.wav"), b"RIFF1111WAVE").expect("tamper source");

    let error = store.install(&pack).expect_err("tampered source must fail");

    assert!(
        error.contains("sha256") || error.contains("bytes"),
        "{error}"
    );
    assert!(store.list().expect("list").is_empty());

    let other = build_pack(&source, "bad-licence", "GPL-3.0-only");
    let error = store.install(&other).expect_err("license must be rejected");

    assert!(error.contains("allowlist"), "{error}");

    let empty = source.join("no-manifest");

    fs::create_dir_all(&empty).expect("dir");

    assert!(store.install(&empty).is_err());

    let _ = fs::remove_dir_all(&root);
    let _ = fs::remove_dir_all(&source);
}

#[cfg(unix)]
#[test]
fn install_rejects_symlink_escapes() {
    let root = unique_dir("symlink");
    let source = unique_dir("symlink-source");
    let outside = unique_dir("symlink-outside");
    let pack = build_pack(&source, "test-pack", "CC0-1.0");

    fs::create_dir_all(&outside).expect("outside");
    fs::write(outside.join("secret.wav"), b"secret").expect("secret");
    fs::remove_file(pack.join("samples/a.wav")).expect("remove sample");
    std::os::unix::fs::symlink(outside.join("secret.wav"), pack.join("samples/a.wav"))
        .expect("symlink");

    let store = ContentStore::new(root.join("content"));
    let error = store.install(&pack).expect_err("symlink escape must fail");

    assert!(
        error.contains("escape") || error.contains("regular file"),
        "{error}"
    );

    let _ = fs::remove_dir_all(&root);
    let _ = fs::remove_dir_all(&source);
    let _ = fs::remove_dir_all(&outside);
}

#[test]
fn list_reports_invalid_manifests_without_failing() {
    let root = unique_dir("invalid");

    fs::create_dir_all(root.join("content/broken")).expect("broken dir");
    fs::write(root.join("content/broken/pack.json"), b"{ not json").expect("write");

    let store = ContentStore::new(root.join("content"));
    let listed = store.list().expect("list");

    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].id, "broken");
    assert!(listed[0].error.is_some());

    let _ = fs::remove_dir_all(&root);
}

#[test]
fn remove_rejects_traversal_ids() {
    let root = unique_dir("traversal");
    let store = ContentStore::new(root.join("content"));

    assert!(store.remove("../outside").is_err());
    assert!(store.remove("").is_err());
    assert!(store.verify("UPPER").is_err());

    let _ = fs::remove_dir_all(&root);
}

#[test]
fn fetched_packs_parse_when_present() {
    let root = std::env::var("NODAW_CONTENT_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|_| {
            PathBuf::from(std::env::var("HOME").unwrap_or_default()).join(".cache/nodaw/content")
        });

    if !root.is_dir() {
        eprintln!("[nodaw] sampler content missing; skipping the fetched-pack check");

        return;
    }

    let store = ContentStore::new(root);
    let listed = store.list().expect("list");

    for pack in &listed {
        assert!(
            pack.error.is_none(),
            "fetched pack `{}` is invalid: {:?}",
            pack.id,
            pack.error
        );
        assert!(
            !pack.instruments.is_empty() || !pack.models.is_empty() || !pack.gear.is_empty(),
            "pack `{}` has no instruments, models or gear",
            pack.id
        );

        if pack.bytes_total <= 64 * 1024 * 1024 {
            let verify = store.verify(&pack.id).expect("verify");

            assert!(
                verify.valid,
                "fetched pack `{}` has broken files: {:?}",
                pack.id, verify.issues
            );
        }
    }
}

#[test]
fn validate_source_rejects_unlisted_escaping_and_symlinked_references() {
    let root = unique_dir("refs");
    let source = unique_dir("refs-source");
    let store = ContentStore::new(root.join("content"));

    let pack = build_pack(&source, "test-pack", "CC0-1.0");
    rewrite_file(&pack, "a.sfz", b"<region> sample=missing.wav\n");

    let error = store
        .validate_source(&pack)
        .expect_err("unlisted reference");

    assert!(error.contains("not listed"), "{error}");

    rewrite_file(&pack, "a.sfz", b"<region> sample=../../outside.wav\n");

    let error = store
        .validate_source(&pack)
        .expect_err("escaping reference");

    assert!(
        error.contains("escapes") || error.contains("relative"),
        "{error}"
    );

    #[cfg(unix)]
    {
        let outside = unique_dir("refs-outside");

        fs::create_dir_all(&outside).expect("outside");
        fs::write(outside.join("canary.wav"), b"RIFF0000WAVE").expect("canary");
        fs::remove_file(pack.join("samples/a.wav")).expect("remove");
        std::os::unix::fs::symlink(outside.join("canary.wav"), pack.join("samples/a.wav"))
            .expect("symlink");
        rewrite_file(&pack, "a.sfz", b"<region> sample=samples/a.wav\n");

        assert!(store.validate_source(&pack).is_err());

        let _ = fs::remove_dir_all(&outside);
    }

    let _ = fs::remove_dir_all(&root);
    let _ = fs::remove_dir_all(&source);
}

#[test]
fn install_bounds_the_copy_by_the_declared_size_and_cleans_staging() {
    let root = unique_dir("bounds");
    let source = unique_dir("bounds-source");
    let pack = build_pack(&source, "test-pack", "CC0-1.0");
    let huge = vec![0u8; 8 * 1024 * 1024];

    fs::write(pack.join("samples/a.wav"), &huge).expect("huge sample");

    let store = ContentStore::new(root.join("content"));
    let error = store.install(&pack).expect_err("oversized file must fail");

    assert!(error.contains("bytes"), "{error}");

    let leftovers: Vec<String> = fs::read_dir(root.join("content"))
        .map(|entries| {
            entries
                .flatten()
                .map(|entry| entry.file_name().to_string_lossy().into_owned())
                .filter(|name| name.starts_with(".staging-") || name.starts_with(".trash-"))
                .collect()
        })
        .unwrap_or_default();

    assert!(leftovers.is_empty(), "staging leftovers: {leftovers:?}");
    assert!(store.list().expect("list").is_empty());

    let _ = fs::remove_dir_all(&root);
    let _ = fs::remove_dir_all(&source);
}

#[test]
fn ensure_root_purges_stale_staging_and_trash() {
    let root = unique_dir("purge");
    let content = root.join("content");

    fs::create_dir_all(content.join(".staging-pack-1")).expect("staging");
    fs::create_dir_all(content.join(".trash-pack-2")).expect("trash");
    fs::write(content.join(".staging-pack-1/file"), b"x").expect("file");

    let store = ContentStore::new(content.clone());

    store.ensure_root().expect("ensure");

    assert!(!content.join(".staging-pack-1").exists());
    assert!(!content.join(".trash-pack-2").exists());

    let _ = fs::remove_dir_all(&root);
}

#[test]
fn a_withdrawn_pack_is_removed_and_never_listed() {
    let root = unique_dir("withdrawn");
    let content = root.join("content");

    fs::create_dir_all(content.join("nodaw-kits/samples")).expect("pack");
    fs::write(content.join("nodaw-kits/pack.json"), b"{}").expect("manifest");

    let store = ContentStore::new(content.clone());

    assert!(store
        .list()
        .expect("list")
        .iter()
        .all(|pack| pack.id != "nodaw-kits"));
    assert!(!content.join("nodaw-kits").exists());

    let _ = fs::remove_dir_all(&root);
}

fn pcm_wav() -> Vec<u8> {
    let samples: Vec<i16> = (0..4_800)
        .map(|index| {
            ((index as f32 / 48_000.0 * 440.0 * std::f32::consts::TAU).sin() * 8_000.0) as i16
        })
        .collect();
    let data: Vec<u8> = samples
        .iter()
        .flat_map(|sample| sample.to_le_bytes())
        .collect();
    let mut wav = Vec::new();

    wav.extend_from_slice(b"RIFF");
    wav.extend_from_slice(&(36 + data.len() as u32).to_le_bytes());
    wav.extend_from_slice(b"WAVEfmt ");
    wav.extend_from_slice(&16u32.to_le_bytes());
    wav.extend_from_slice(&1u16.to_le_bytes());
    wav.extend_from_slice(&1u16.to_le_bytes());
    wav.extend_from_slice(&48_000u32.to_le_bytes());
    wav.extend_from_slice(&96_000u32.to_le_bytes());
    wav.extend_from_slice(&2u16.to_le_bytes());
    wav.extend_from_slice(&16u16.to_le_bytes());
    wav.extend_from_slice(b"data");
    wav.extend_from_slice(&(data.len() as u32).to_le_bytes());
    wav.extend_from_slice(&data);

    wav
}

#[test]
fn install_and_verify_list_what_the_sampler_ignores() {
    let root = unique_dir("diagnostics");
    let pack = build_pack(&root, "diag-pack", "CC0-1.0");
    let store = ContentStore::new(root.join("content"));

    rewrite_file(&pack, "samples/a.wav", &pcm_wav());
    rewrite_file(
        &pack,
        "a.sfz",
        b"<region> sample=samples/a.wav key=60 region_label=Soft nodaw_made_up_opcode=3\n",
    );

    let installed = store.install(&pack).expect("install");
    let listed = store.list().expect("list");
    let expected = vec!["diag-pack/test: the sampler ignores nodaw_made_up_opcode".to_string()];

    assert_eq!(
        installed.warnings, expected,
        "cosmetic labels are not warnings"
    );
    assert_eq!(
        listed
            .iter()
            .find(|summary| summary.id == "diag-pack")
            .map(|summary| summary.warnings.clone()),
        Some(expected)
    );

    let stored = root
        .join("content/diag-pack")
        .join(crate::content::diagnostics::DIAGNOSTICS_FILE);

    fs::write(&stored, r#"{"manifestHash":"other","warnings":["stale"]}"#).expect("stale");
    assert!(store.list().expect("list")[0].warnings.is_empty());

    store.verify("diag-pack").expect("verify");
    assert_eq!(
        store.list().expect("list")[0].warnings.len(),
        1,
        "verify refreshes the findings"
    );

    let _ = fs::remove_dir_all(&root);
}

#[test]
fn a_verified_pack_is_remembered_until_one_of_its_files_changes() {
    let root = unique_dir("verified");
    let source = unique_dir("verified-source");
    let pack = build_pack(&source, "kept-pack", "CC0-1.0");
    let content = root.join("content");
    let store = ContentStore::new(content.clone());
    let remembered = |store: &ContentStore| {
        crate::content::verified::verify_remembered(store, &content, "kept-pack").expect("verify")
    };

    store.install(&pack).expect("install");
    assert!(remembered(&store), "verified in full the first time");

    let wav = content.join("kept-pack/samples/a.wav");
    let modified = fs::metadata(&wav)
        .and_then(|metadata| metadata.modified())
        .expect("time");

    fs::write(&wav, b"RIFF1111WAVE").expect("same length");
    fs::File::options()
        .append(true)
        .open(&wav)
        .and_then(|file| file.set_modified(modified))
        .expect("same time");
    assert!(remembered(&store), "an untouched pack is not hashed again");

    fs::File::options()
        .append(true)
        .open(&wav)
        .and_then(|file| file.set_modified(modified + std::time::Duration::from_secs(5)))
        .expect("touch");
    assert!(!remembered(&store), "a touched file is hashed again");
    assert!(root.join("content-verified.json").exists());
}

#[test]
fn a_model_whose_runtime_the_app_lacks_is_left_out_of_the_summary() {
    let model = |id: &str, runtime: &str| PackModel {
        id: id.into(),
        name: id.into(),
        kind: "lyrics".into(),
        version: "1".into(),
        description: "Model.".into(),
        runtime: runtime.into(),
        files: Default::default(),
        options: Default::default(),
        attribution: None,
    };
    let models = [
        model("pack/analysis", "onnxruntime"),
        model("pack/lyrics", "whisper"),
    ];

    assert_eq!(
        runnable_models(&models, &|runtime| runtime == "onnxruntime")
            .iter()
            .map(|model| model.id.as_str())
            .collect::<Vec<_>>(),
        ["pack/analysis"]
    );
}

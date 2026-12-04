use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Arc;

use axum::extract::{Path as UrlPath, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::Router;
use sha2::{Digest, Sha256};

use super::index::{IndexFile, IndexInstrument, IndexPack};
use super::{DownloadError, PackDownload};
use crate::content::manifest::{PackLicense, PACK_FORMAT_ID, PACK_FORMAT_VERSION};

const SAMPLE_BYTES: usize = 300_000;

#[derive(Default)]
struct Server {
    files: HashMap<String, Vec<u8>>,
    ignore_ranges: bool,
    ranged_requests: AtomicUsize,
}

async fn serve_file(
    UrlPath(name): UrlPath<String>,
    State(server): State<Arc<Server>>,
    headers: HeaderMap,
) -> Response {
    let Some(bytes) = server.files.get(&name) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let start = headers
        .get(header::RANGE)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.strip_prefix("bytes="))
        .and_then(|value| value.trim_end_matches('-').parse::<usize>().ok());

    match start {
        Some(start) if !server.ignore_ranges => {
            server.ranged_requests.fetch_add(1, Ordering::Relaxed);

            (StatusCode::PARTIAL_CONTENT, bytes[start..].to_vec()).into_response()
        }
        _ => (StatusCode::OK, bytes.clone()).into_response(),
    }
}

async fn start_server(server: Arc<Server>) -> String {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("bind");
    let address = listener.local_addr().expect("address");
    let app = Router::new()
        .route("/{name}", get(serve_file))
        .with_state(server);

    tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });

    format!("http://{address}")
}

fn unique_dir(tag: &str) -> PathBuf {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or_default();

    std::env::temp_dir().join(format!(
        "nodaw-download-{tag}-{}-{nanos}",
        std::process::id()
    ))
}

fn sha256_hex(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

fn pack_archive(id: &str) -> (Vec<u8>, String, u64) {
    let sfz = b"<region> sample=samples/a.wav\n".to_vec();
    let mut wav = b"RIFF0000WAVE".to_vec();

    wav.extend((0..SAMPLE_BYTES).map(|index| (index * 31 % 251) as u8));

    let revision = sha256_hex(id.as_bytes());
    let manifest = serde_json::json!({
        "format": { "id": PACK_FORMAT_ID, "version": PACK_FORMAT_VERSION },
        "id": id,
        "name": "Download Pack",
        "version": "1.0.0",
        "revision": revision,
        "license": { "id": "CC0-1.0", "author": "Tester", "source": "https://example.com/pack" },
        "files": [
            { "path": "a.sfz", "sha256": sha256_hex(&sfz), "bytes": sfz.len() },
            { "path": "samples/a.wav", "sha256": sha256_hex(&wav), "bytes": wav.len() }
        ],
        "instruments": [{
            "id": format!("{id}/test"),
            "name": "Test",
            "path": "a.sfz",
            "roles": ["keys"],
            "tags": ["test"],
            "description": "A test instrument."
        }]
    });
    let mut writer = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    let options =
        zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);

    for (name, bytes) in [
        (
            "pack.json",
            serde_json::to_vec(&manifest).expect("manifest"),
        ),
        ("a.sfz", sfz.clone()),
        ("samples/a.wav", wav.clone()),
    ] {
        writer.start_file(name, options).expect("entry");
        writer.write_all(&bytes).expect("write");
    }

    let archive = writer.finish().expect("zip").into_inner();

    (archive, revision, (sfz.len() + wav.len()) as u64)
}

async fn publish(id: &str, parts: usize, ignore_ranges: bool) -> (IndexPack, Arc<Server>) {
    let (archive, revision, installed_bytes) = pack_archive(id);
    let size = archive.len().div_ceil(parts);
    let mut server = Server {
        ignore_ranges,
        ..Server::default()
    };
    let mut names = Vec::new();

    for (index, chunk) in archive.chunks(size).enumerate() {
        let name = format!("{id}.zip.{:03}", index + 1);

        server.files.insert(name.clone(), chunk.to_vec());
        names.push(name);
    }

    let server = Arc::new(server);
    let base = start_server(server.clone()).await;
    let pack = IndexPack {
        id: id.into(),
        name: "Download Pack".into(),
        version: "1.0.0".into(),
        revision,
        tier: "optional".into(),
        summary: "A pack for the download tests.".into(),
        license: PackLicense {
            id: "CC0-1.0".into(),
            author: "Tester".into(),
            source: "https://example.com/pack".into(),
        },
        installed_bytes,
        instruments: vec![IndexInstrument {
            id: format!("{id}/test"),
            name: "Test".into(),
            roles: vec!["keys".into()],
            tags: vec!["test".into()],
            description: "A test instrument.".into(),
        }],
        models: Vec::new(),
        acceptance: None,
        manifest: None,
        sources: Default::default(),
        parts: names
            .iter()
            .map(|name| {
                let bytes = &server.files[name];

                IndexFile {
                    url: format!("{base}/{name}"),
                    bytes: bytes.len() as u64,
                    sha256: sha256_hex(bytes),
                }
            })
            .collect(),
        demo: None,
    };

    (pack, server)
}

async fn run(
    root: &Path,
    pack: &IndexPack,
    cancel: &AtomicBool,
) -> Result<crate::content::ContentPackSummary, DownloadError> {
    let client = super::http_client().expect("client");
    let job = PackDownload {
        root,
        pack,
        client: &client,
        cancel,
    };

    job.run(&mut |_, _, _| {}).await
}

fn download_folder(root: &Path, pack: &IndexPack) -> PathBuf {
    root.join(super::job::DOWNLOADS_DIR)
        .join(format!("{}-{}", pack.id, &pack.revision[..12]))
}

#[tokio::test]
async fn a_split_archive_downloads_and_installs() {
    let root = unique_dir("split");
    let (pack, _server) = publish("split-pack", 3, false).await;

    let summary = run(&root, &pack, &AtomicBool::new(false))
        .await
        .expect("install");

    assert_eq!(summary.id, "split-pack");
    assert_eq!(summary.revision.as_deref(), Some(pack.revision.as_str()));
    assert!(root.join("split-pack/samples/a.wav").is_file());
    assert!(
        !download_folder(&root, &pack).exists(),
        "the download folder is removed after the install"
    );

    let _ = fs::remove_dir_all(&root);
}

#[tokio::test]
async fn an_interrupted_part_resumes_with_a_range_request() {
    let root = unique_dir("resume");
    let (pack, server) = publish("resume-pack", 1, false).await;
    let part = &server.files[&format!("resume-pack.zip.{:03}", 1)];
    let folder = download_folder(&root, &pack);

    fs::create_dir_all(&folder).expect("folder");
    fs::write(folder.join("part-001.part"), &part[..part.len() / 2]).expect("partial");

    run(&root, &pack, &AtomicBool::new(false))
        .await
        .expect("install");

    assert_eq!(server.ranged_requests.load(Ordering::Relaxed), 1);
    assert!(root.join("resume-pack/a.sfz").is_file());

    let _ = fs::remove_dir_all(&root);
}

#[tokio::test]
async fn a_server_without_ranges_restarts_the_part() {
    let root = unique_dir("restart");
    let (pack, server) = publish("restart-pack", 1, true).await;
    let folder = download_folder(&root, &pack);

    fs::create_dir_all(&folder).expect("folder");
    fs::write(folder.join("part-001.part"), b"stale bytes").expect("partial");

    run(&root, &pack, &AtomicBool::new(false))
        .await
        .expect("install");

    assert_eq!(server.ranged_requests.load(Ordering::Relaxed), 0);
    assert!(root.join("restart-pack/samples/a.wav").is_file());

    let _ = fs::remove_dir_all(&root);
}

#[tokio::test]
async fn a_hash_mismatch_fails_and_drops_the_partial_part() {
    let root = unique_dir("hash");
    let (mut pack, _server) = publish("hash-pack", 1, false).await;

    pack.parts[0].sha256 = "0".repeat(64);

    let error = run(&root, &pack, &AtomicBool::new(false))
        .await
        .expect_err("mismatch");

    assert!(
        matches!(&error, DownloadError::Failed(message) if message.contains("sha256")),
        "{error}"
    );
    assert!(!download_folder(&root, &pack).join("part-001.part").exists());
    assert!(!root.join("hash-pack").exists());

    let _ = fs::remove_dir_all(&root);
}

#[tokio::test]
async fn a_pack_larger_than_the_free_disk_space_is_refused_before_downloading() {
    let root = unique_dir("disk");
    let (mut pack, server) = publish("disk-pack", 1, false).await;

    pack.installed_bytes = u64::MAX / 4;

    let error = run(&root, &pack, &AtomicBool::new(false))
        .await
        .expect_err("no space");

    assert!(
        matches!(&error, DownloadError::Failed(message) if message.contains("not enough disk space")),
        "{error}"
    );
    assert_eq!(server.ranged_requests.load(Ordering::Relaxed), 0);
    assert!(!download_folder(&root, &pack).join("part-001").exists());

    let _ = fs::remove_dir_all(&root);
}

#[tokio::test]
async fn a_cancelled_download_keeps_its_bytes_and_resumes() {
    let root = unique_dir("cancel");
    let (pack, server) = publish("cancel-pack", 1, false).await;

    let error = run(&root, &pack, &AtomicBool::new(true))
        .await
        .expect_err("cancelled");

    assert!(matches!(error, DownloadError::Cancelled));
    assert!(!root.join("cancel-pack").exists());

    run(&root, &pack, &AtomicBool::new(false))
        .await
        .expect("resumed install");

    assert!(root.join("cancel-pack/a.sfz").is_file());
    assert!(server.ranged_requests.load(Ordering::Relaxed) <= 1);

    let _ = fs::remove_dir_all(&root);
}

#[test]
fn the_index_accepts_https_packs_and_rejects_unsafe_entries() {
    let pack = serde_json::json!({
        "id": "sax",
        "name": "Saxophones",
        "version": "1.0",
        "revision": "a".repeat(64),
        "tier": "recommended",
        "summary": "Recorded saxophones.",
        "license": { "id": "CC-BY-4.0", "author": "Tester", "source": "https://example.com/sax" },
        "installedBytes": 1000,
        "instruments": [{ "id": "sax/tenor", "name": "Tenor", "roles": ["lead"], "tags": ["sax"], "description": "Tenor sax." }],
        "parts": [{ "url": "https://example.com/sax.zip", "bytes": 900, "sha256": "b".repeat(64) }]
    });
    let index = |packs: Vec<serde_json::Value>| {
        super::ContentIndex::parse(&serde_json::json!({ "format": { "id": "nodaw/content-index", "version": 1 }, "packs": packs }).to_string())
    };
    let with = |field: &str, value: serde_json::Value| {
        let mut changed = pack.clone();

        changed[field] = value;
        changed
    };

    assert!(index(vec![pack.clone()]).is_ok());
    assert!(
        index(vec![pack.clone(), pack.clone()]).is_err(),
        "a pack listed twice"
    );
    assert!(
        index(vec![with("tier", serde_json::json!("premium"))]).is_err(),
        "an unknown tier"
    );

    let share_alike = |tier: &str| {
        let mut changed = with("tier", serde_json::json!(tier));

        changed["license"]["id"] = serde_json::json!("CC-BY-SA-4.0");
        changed
    };

    assert!(
        index(vec![share_alike("core")]).is_err(),
        "a CC-BY-SA pack offered as core"
    );
    assert!(index(vec![share_alike("share-alike")]).is_ok());
    assert!(
        index(vec![with("tier", serde_json::json!("share-alike"))]).is_err(),
        "a CC-BY pack labeled share-alike"
    );
    assert!(index(vec![with("parts", serde_json::json!([{ "url": "http://example.com/sax.zip", "bytes": 900, "sha256": "b".repeat(64) }]))]).is_err(), "a plain http part");
    assert!(
        index(vec![with("parts", serde_json::json!([]))]).is_err(),
        "a pack without parts"
    );
    assert!(index(vec![with("instruments", serde_json::json!([{ "id": "other/tenor", "name": "Tenor", "roles": ["lead"], "tags": [], "description": "Tenor sax." }]))]).is_err(), "an instrument outside its pack");
}

#[test]
fn a_licence_exception_needs_terms_to_accept_and_only_it_does() {
    let pack = serde_json::json!({
        "id": "stable-audio-sfx",
        "name": "Stable Audio 3 Small SFX",
        "version": "1.0",
        "revision": "a".repeat(64),
        "tier": "optional",
        "summary": "Text to sound effects.",
        "license": { "id": "LicenseRef-StabilityAI-Community", "author": "Stability AI Ltd.", "source": "https://example.com/sa3" },
        "installedBytes": 1000,
        "models": [{ "id": "stable-audio-sfx/small-sfx", "name": "Small SFX", "kind": "sfx-generator", "description": "Generator.", "runtime": "sa3" }],
        "acceptance": { "summary": "Free below USD 1M revenue.", "documents": [{ "title": "Licence", "url": "https://example.com/license" }] },
        "parts": [{ "url": "https://example.com/sa3.zip", "bytes": 900, "sha256": "b".repeat(64) }]
    });
    let parse = |pack: &serde_json::Value| {
        super::ContentIndex::parse(&serde_json::json!({ "format": { "id": "nodaw/content-index", "version": 1 }, "packs": [pack] }).to_string())
    };
    let mut without_terms = pack.clone();
    let mut other_pack = pack.clone();
    let mut plain_licence = pack.clone();

    without_terms.as_object_mut().unwrap().remove("acceptance");
    other_pack["id"] = serde_json::json!("other-sfx");
    other_pack["models"][0]["id"] = serde_json::json!("other-sfx/small-sfx");
    plain_licence["license"]["id"] = serde_json::json!("CC0-1.0");

    assert!(parse(&pack).is_ok());
    assert!(parse(&without_terms).unwrap_err().contains("accept"));
    assert!(
        parse(&other_pack).unwrap_err().contains("allowlist"),
        "the exception is bound to its pack"
    );
    assert!(parse(&plain_licence).unwrap_err().contains("no acceptance"));
}

fn loose_pack(base: &str, server: &mut Server) -> serde_json::Value {
    let files: Vec<(&str, Vec<u8>, Option<&str>)> = vec![
        ("models/vocals.onnx", vec![7u8; 4096], None),
        ("models/vocals.json", b"{}".to_vec(), None),
        (
            "models/lyrics.bin",
            vec![9u8; 2048],
            Some("loose-pack/lyrics"),
        ),
        ("LICENSE.txt", b"MIT".to_vec(), None),
    ];
    let mut sources = serde_json::Map::new();
    let mut entries = Vec::new();

    for (path, bytes, model) in &files {
        let name = path.replace('/', "-");

        sources.insert(
            (*path).into(),
            serde_json::json!([format!("{base}/gone-{name}"), format!("{base}/{name}")]),
        );
        entries.push(
            serde_json::json!({ "path": path, "sha256": sha256_hex(bytes), "bytes": bytes.len() }),
        );

        if let Some(model) = model {
            entries.last_mut().unwrap()["model"] = serde_json::json!(model);
        }

        server.files.insert(name, bytes.clone());
    }

    let revision = "c".repeat(64);
    let models = serde_json::json!([
        { "id": "loose-pack/vocals", "name": "Vocals", "kind": "vocal-separation", "version": "1", "description": "Vocals.", "runtime": "onnxruntime", "files": { "separation": "models/vocals.onnx", "config": "models/vocals.json" } },
        { "id": "loose-pack/lyrics", "name": "Lyrics", "kind": "lyrics", "version": "1", "description": "Lyrics.", "runtime": "whisper", "files": { "model": "models/lyrics.bin" } }
    ]);
    let license = serde_json::json!({ "id": "MIT", "author": "Authors", "source": "https://example.com/models" });

    serde_json::json!({
        "id": "loose-pack",
        "name": "Loose Pack",
        "version": "1",
        "revision": revision,
        "tier": "optional",
        "summary": "Models.",
        "license": license,
        "installedBytes": files.iter().map(|(_, bytes, _)| bytes.len()).sum::<usize>(),
        "models": models.as_array().unwrap().iter().map(|model| serde_json::json!({ "id": model["id"], "name": model["name"], "kind": model["kind"], "description": model["description"], "runtime": model["runtime"] })).collect::<Vec<_>>(),
        "manifest": { "format": { "id": PACK_FORMAT_ID, "version": PACK_FORMAT_VERSION }, "id": "loose-pack", "name": "Loose Pack", "version": "1", "revision": revision, "license": license, "files": entries, "models": models },
        "sources": sources
    })
}

fn parse_index(packs: Vec<serde_json::Value>) -> Result<super::ContentIndex, String> {
    super::ContentIndex::parse(&serde_json::json!({ "format": { "id": "nodaw/content-index", "version": 1 }, "packs": packs }).to_string())
}

#[tokio::test]
async fn a_model_pack_downloads_file_by_file_without_the_models_this_build_cannot_run() {
    let root = unique_dir("loose");
    let mut server = Server::default();
    let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("bind");
    let base = format!("http://{}", listener.local_addr().expect("address"));
    let entry = loose_pack(&base, &mut server);

    drop(listener);

    let served = start_server(Arc::new(server)).await;
    let entry: serde_json::Value =
        serde_json::from_str(&entry.to_string().replace(&base, &served)).expect("entry");
    let index = parse_index(vec![entry])
        .expect("index")
        .for_runtimes(&|runtime| runtime == "onnxruntime");
    let pack = &index.packs[0];

    assert_eq!(
        pack.models.len(),
        1,
        "no Whisper runtime: the lyrics model is left out"
    );
    assert_eq!(pack.installed_bytes, 4096 + 2 + 3);

    run(&root, pack, &AtomicBool::new(false))
        .await
        .expect("install");

    let installed: serde_json::Value =
        serde_json::from_slice(&fs::read(root.join("loose-pack/pack.json")).expect("manifest"))
            .expect("json");

    assert_eq!(installed["models"].as_array().map(Vec::len), Some(1));
    assert!(
        root.join("loose-pack/models/vocals.onnx").is_file(),
        "the second source answered"
    );
    assert!(
        !root.join("loose-pack/models/lyrics.bin").exists(),
        "the lyrics file is not downloaded"
    );
    assert!(parse_index(vec![])
        .expect("empty")
        .for_runtimes(&|_| false)
        .packs
        .is_empty());

    let _ = fs::remove_dir_all(&root);
}

#[test]
fn a_model_pack_entry_names_its_runtimes_and_a_source_for_every_file() {
    let mut server = Server::default();
    let entry = loose_pack("https://example.com", &mut server);
    let with = |change: &dyn Fn(&mut serde_json::Value)| {
        let mut changed = entry.clone();

        change(&mut changed);
        parse_index(vec![changed])
    };

    assert!(with(&|_| {}).is_ok());
    assert!(
        with(&|pack| pack["models"][0]["runtime"] = serde_json::json!("whisper")).is_err(),
        "a runtime of another kind"
    );
    assert!(
        with(&|pack| {
            pack["sources"]
                .as_object_mut()
                .unwrap()
                .remove("LICENSE.txt");
        })
        .is_err(),
        "a file without a source"
    );
    assert!(
        with(&|pack| pack["sources"]["LICENSE.txt"] =
            serde_json::json!(["ftp://example.com/LICENSE.txt"]))
        .is_err(),
        "not https"
    );
    assert!(
        with(&|pack| pack["installedBytes"] = serde_json::json!(1)).is_err(),
        "the size the files add up to"
    );
    assert!(
        with(&|pack| pack["manifest"]["files"][0]["path"] =
            serde_json::json!("runtime/libonnxruntime.so"))
        .is_err(),
        "no libraries in a pack"
    );
}

#[tokio::test]
async fn cancel_stops_a_download_while_the_server_stalls() {
    let root = unique_dir("stall");
    let (pack, _server) = publish("stall-pack", 1, false).await;
    let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("bind");
    let address = listener.local_addr().expect("address");
    let length = pack.parts[0].bytes;

    std::thread::spawn(move || {
        use std::io::{Read, Write};

        if let Ok((mut stream, _)) = listener.accept() {
            let mut request = [0u8; 1024];
            let _ = stream.read(&mut request);
            let _ = write!(
                stream,
                "HTTP/1.1 200 OK\r\nContent-Length: {length}\r\n\r\n"
            );
            let _ = stream.write_all(&[0u8; 8192]);
            let _ = stream.flush();

            std::thread::sleep(std::time::Duration::from_secs(20));
        }
    });

    let mut stalled = pack.clone();

    stalled.parts[0].url = format!("http://{address}/stall.zip");

    let cancel = Arc::new(AtomicBool::new(false));
    let flag = cancel.clone();

    tokio::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(400)).await;
        flag.store(true, Ordering::Relaxed);
    });

    let started = std::time::Instant::now();
    let error = run(&root, &stalled, &cancel).await.expect_err("cancelled");

    assert!(matches!(error, DownloadError::Cancelled), "{error}");
    assert!(
        started.elapsed() < std::time::Duration::from_secs(3),
        "cancel waited for the server"
    );
    assert!(
        download_folder(&root, &stalled)
            .join("part-001.part")
            .exists(),
        "the received bytes stay for a resume"
    );

    let _ = fs::remove_dir_all(&root);
}

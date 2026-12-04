use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

use super::catalog;
use super::install::{self, ArchivePart, ContentPart, InstallRecord};
use super::unpack::{self, ArchiveKind, Selection};

fn record(id: &str) -> InstallRecord {
    InstallRecord {
        id: id.into(),
        name: id.into(),
        version: "1".into(),
        files: Vec::new(),
        source: "catalog".into(),
    }
}

const ELF: &[u8] = b"\x7fELF plugin";

fn picked(archive: &Path) -> ArchivePart<'_> {
    ArchivePart {
        path: archive,
        kind: ArchiveKind::Zip,
        wanted: &[],
    }
}

fn file_record() -> InstallRecord {
    InstallRecord {
        source: install::FILE_SOURCE.into(),
        ..record("file-provisional")
    }
}

fn zip_with(path: &Path, entries: &[(&str, &[u8])]) {
    let mut writer = zip::ZipWriter::new(fs::File::create(path).expect("zip"));

    for (name, bytes) in entries {
        writer
            .start_file(*name, zip::write::SimpleFileOptions::default())
            .expect("entry");
        writer.write_all(bytes).expect("bytes");
    }

    writer.finish().expect("finish");
}

#[test]
fn installs_only_the_listed_plugin_files_and_replaces_an_older_install() {
    let dir = tempfile::tempdir().expect("temp");
    let archive = dir.path().join("synth.zip");
    let root = dir.path().join("plugins");

    zip_with(
        &archive,
        &[
            ("pack/Synth.clap", b"clap"),
            ("pack/Synth.vst3/Contents/x86_64-linux/Synth.so", b"vst3"),
            ("pack/Synth", b"standalone app"),
            ("pack/install.sh", b"sudo rm -rf /"),
        ],
    );

    let wanted = vec!["pack/Synth.clap".to_string(), "pack/Synth.vst3".to_string()];
    let part = ArchivePart {
        path: &archive,
        kind: ArchiveKind::Zip,
        wanted: &wanted,
    };

    fs::create_dir_all(root.join("synth")).expect("old");
    fs::write(root.join("synth/nodaw-install.json"), "{}").expect("old record");
    fs::write(root.join("synth/stale.clap"), "old").expect("old file");

    let installed = install::install(&root, record("synth"), &part, None).expect("install");

    assert_eq!(installed.files, ["Synth.clap", "Synth.vst3"]);
    assert!(root
        .join("synth/Synth.vst3/Contents/x86_64-linux/Synth.so")
        .is_file());
    assert!(!root.join("synth/stale.clap").exists());
    assert!(!root.join("synth/install.sh").exists() && !root.join("synth/Synth").exists());
    assert_eq!(install::installed(&root), [installed]);
}

#[test]
fn a_picked_file_installs_every_bundle_it_holds_and_content_lands_beside_them() {
    let dir = tempfile::tempdir().expect("temp");
    let archive = dir.path().join("user.zip");
    let data = dir.path().join("data.zip");
    let root = dir.path().join("plugins");

    zip_with(&archive, &[("a/b/Pad.clap", ELF), ("Readme.txt", b"hi")]);
    zip_with(&data, &[("Vendor/Data/patches/p.fxp", b"patch")]);

    let wanted_data = vec!["Vendor/Data".to_string()];
    let content = ContentPart {
        archive: ArchivePart {
            path: &data,
            kind: ArchiveKind::Zip,
            wanted: &wanted_data,
        },
        to: "Data",
    };
    let installed = install::install(
        &root,
        record("file-pad"),
        &ArchivePart {
            path: &archive,
            kind: ArchiveKind::Zip,
            wanted: &[],
        },
        Some(&content),
    )
    .expect("install");

    assert_eq!(installed.files, ["Pad.clap"]);
    assert!(root.join("file-pad/Data/patches/p.fxp").is_file());
}

#[test]
fn a_picked_file_takes_only_this_systems_builds_and_replaces_its_older_download() {
    let dir = tempfile::tempdir().expect("temp");
    let first = dir.path().join("pad-1.0.zip");
    let second = dir.path().join("pad-1.1.zip");
    let root = dir.path().join("plugins");
    let linux = format!(
        "linux/Pad.vst3/Contents/{}-linux/Pad.so",
        std::env::consts::ARCH
    );

    zip_with(
        &first,
        &[
            ("Win64/Pad.vst3/Contents/x86_64-win/Pad.vst3", b"MZ"),
            ("__MACOSX/linux/._Pad.clap", b"fork"),
            ("linux/.Hidden.clap", ELF),
            ("linux/Pad.clap", ELF),
            ("linux/Notes.clap", b"not a library"),
            (&linux, ELF),
        ],
    );
    zip_with(&second, &[("Pad.clap", ELF)]);

    let installed = install::install(&root, file_record(), &picked(&first), None).expect("install");

    assert_eq!(installed.id, "file-pad");
    assert_eq!(installed.files, ["Pad.clap", "Pad.vst3"]);
    assert!(root
        .join("file-pad/Pad.vst3")
        .join(linux.trim_start_matches("linux/Pad.vst3/"))
        .is_file());

    let updated = install::install(&root, file_record(), &picked(&second), None).expect("update");

    assert_eq!(install::installed(&root), [updated]);
}

#[test]
fn reads_a_zstd_debian_package() {
    let dir = tempfile::tempdir().expect("temp");
    let deb = dir.path().join("pad.deb");
    let mut tar = tar::Builder::new(Vec::new());
    let mut header = tar::Header::new_gnu();

    header.set_size(ELF.len() as u64);
    header.set_mode(0o644);
    tar.append_data(&mut header, "./usr/lib/clap/Pad.clap", ELF)
        .expect("tar entry");

    let data = ruzstd::encoding::compress_to_vec(
        tar.into_inner().expect("tar").as_slice(),
        ruzstd::encoding::CompressionLevel::Fastest,
    );
    let mut builder = ar::Builder::new(fs::File::create(&deb).expect("deb"));

    builder
        .append(
            &ar::Header::new(b"debian-binary".to_vec(), 4),
            &b"2.0\n"[..],
        )
        .expect("debian-binary");
    builder
        .append(
            &ar::Header::new(b"data.tar.zst".to_vec(), data.len() as u64),
            data.as_slice(),
        )
        .expect("data");
    drop(builder);

    let staging = dir.path().join("staging");
    let wanted = vec!["usr/lib/clap/Pad.clap".to_string()];

    unpack::extract(
        &deb,
        ArchiveKind::Deb,
        &Selection { wanted: &wanted },
        &staging,
    )
    .expect("deb");

    assert_eq!(
        fs::read(staging.join("usr/lib/clap/Pad.clap")).expect("plugin"),
        ELF
    );
}

#[test]
fn refuses_escaping_paths_links_and_archives_without_plugins() {
    let dir = tempfile::tempdir().expect("temp");
    let slip = dir.path().join("slip.zip");
    let staging = dir.path().join("staging");

    zip_with(&slip, &[("../../evil.clap", b"x")]);

    let error = unpack::extract(
        &slip,
        ArchiveKind::Zip,
        &Selection { wanted: &[] },
        &staging,
    )
    .expect_err("zip slip");

    assert!(error.contains("unsafe archive entry"), "{error}");
    assert!(!dir.path().join("evil.clap").exists());

    let linked = dir.path().join("linked.tar.gz");
    let mut builder = tar::Builder::new(flate2::write::GzEncoder::new(
        fs::File::create(&linked).expect("tar"),
        flate2::Compression::fast(),
    ));
    let mut header = tar::Header::new_gnu();

    header.set_entry_type(tar::EntryType::Symlink);
    header.set_size(0);
    builder
        .append_link(&mut header, "Synth.vst3/Contents/lib.so", "/etc/passwd")
        .expect("link");
    builder.into_inner().expect("gz").finish().expect("finish");

    let error = unpack::extract(
        &linked,
        ArchiveKind::TarGz,
        &Selection { wanted: &[] },
        &staging,
    )
    .expect_err("link");

    assert!(error.contains("is a link"), "{error}");

    let empty = dir.path().join("empty.zip");

    zip_with(&empty, &[("Readme.txt", b"hi")]);

    let error = install::install(
        &dir.path().join("plugins"),
        record("file-empty"),
        &ArchivePart {
            path: &empty,
            kind: ArchiveKind::Zip,
            wanted: &[],
        },
        None,
    )
    .expect_err("nothing");

    assert!(error.contains("no CLAP or VST3 plugin"), "{error}");
}

#[test]
fn removes_only_what_nodaw_installed() {
    let dir = tempfile::tempdir().expect("temp");
    let root = dir.path().join("plugins");

    fs::create_dir_all(root.join("mine")).expect("mine");
    fs::write(root.join("mine/nodaw-install.json"), "{}").expect("record");
    fs::create_dir_all(root.join("theirs")).expect("theirs");

    assert!(install::uninstall(&root, "theirs").is_err());
    assert!(install::uninstall(&root, "../mine").is_err());
    install::uninstall(&root, "mine").expect("uninstall");
    assert!(!root.join("mine").exists() && root.join("theirs").exists());
}

#[test]
fn the_catalog_parses_with_pinned_downloads_and_known_formats() {
    let entries = catalog::entries();

    if cfg!(all(target_os = "linux", target_arch = "x86_64")) {
        assert!(entries.len() >= 9);
    } else if cfg!(all(target_os = "windows", target_arch = "x86_64")) {
        assert!(entries.len() >= 5);
        assert!(entries.iter().all(|entry| entry.min_glibc.is_none()));
    } else {
        assert!(entries.is_empty());

        return;
    }

    for entry in entries {
        assert!(entry.download.url.starts_with("https://"), "{}", entry.id);
        assert_eq!(entry.download.sha256.len(), 64, "{}", entry.id);
        assert!(
            ArchiveKind::parse(&entry.download.archive).is_some(),
            "{}",
            entry.id
        );
        assert!(!entry.files.is_empty(), "{}", entry.id);
    }

    assert_eq!(install::parse_version("2.38"), Some((2, 38)));
    assert_eq!(install::parse_version("2.35-0ubuntu3"), Some((2, 35)));
}

#[test]
fn real_catalog_archives_unpack_to_their_plugin_files() {
    let downloads =
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../target/plugin-catalog-research/dl");

    for entry in catalog::entries() {
        let Some(archive) = fs::read_dir(downloads.join(&entry.id))
            .ok()
            .and_then(|mut files| files.find_map(|file| file.ok().map(|file| file.path())))
        else {
            continue;
        };
        let staging = tempfile::tempdir().expect("temp");
        let kind = ArchiveKind::parse(&entry.download.archive).expect("kind");

        unpack::extract(
            &archive,
            kind,
            &Selection {
                wanted: &entry.files,
            },
            staging.path(),
        )
        .unwrap_or_else(|error| panic!("{}: {error}", entry.id));

        for file in &entry.files {
            assert!(
                staging.path().join(file.trim_start_matches("./")).exists(),
                "{}: {file}",
                entry.id
            );
        }
    }
}

use std::fs::File;
use std::path::PathBuf;
use std::time::{Duration, UNIX_EPOCH};

use nodaw_plugin_ipc::client::fingerprint;

fn bundle(name: &str) -> PathBuf {
    let root =
        std::env::temp_dir().join(format!("nodaw-fingerprint-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);

    std::fs::create_dir_all(root.join("Contents/x86_64-linux")).expect("bundle");
    std::fs::create_dir_all(root.join("Contents/Resources")).expect("bundle");
    root
}

fn write(path: PathBuf, bytes: &[u8], modified: u64) {
    std::fs::write(&path, bytes).expect("write");
    File::options()
        .write(true)
        .open(&path)
        .and_then(|file| file.set_modified(UNIX_EPOCH + Duration::from_secs(modified)))
        .expect("mtime");
}

#[test]
fn a_same_size_binary_behind_a_newer_resource_changes_the_bundle() {
    let root = bundle("binary");
    let binary = root.join("Contents/x86_64-linux/plugin.so");

    write(root.join("Contents/Resources/info.txt"), b"resource", 300);
    write(binary.clone(), b"build-01", 100);

    let before = fingerprint(&root).expect("fingerprint");

    write(binary, b"build-02", 200);

    assert_ne!(fingerprint(&root).expect("fingerprint"), before);
    assert_eq!(fingerprint(&root), fingerprint(&root));
    let _ = std::fs::remove_dir_all(root);
}

#[cfg(unix)]
#[test]
fn an_incomplete_walk_has_no_fingerprint() {
    use std::os::unix::fs::PermissionsExt;

    let root = bundle("unreadable");
    let resources = root.join("Contents/Resources");

    write(resources.join("info.txt"), b"resource", 300);
    std::fs::set_permissions(&resources, std::fs::Permissions::from_mode(0o000)).expect("chmod");

    let readable = std::fs::read_dir(&resources).is_ok();

    if !readable {
        assert_eq!(fingerprint(&root), None);
    }

    std::fs::set_permissions(&resources, std::fs::Permissions::from_mode(0o755)).expect("chmod");
    let _ = std::fs::remove_dir_all(root);
}

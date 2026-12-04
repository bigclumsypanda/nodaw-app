use std::fs;
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};

const WITHDRAWN_PACKS: &[&str] = &["nodaw-kits"];

static NONCE: AtomicU64 = AtomicU64::new(0);

pub fn retire(root: &Path, name: &str) -> bool {
    if !WITHDRAWN_PACKS.contains(&name) {
        return false;
    }

    let nonce = NONCE.fetch_add(1, Ordering::Relaxed);
    let trash = root.join(format!(".trash-{name}-{}-{nonce}", std::process::id()));

    if fs::rename(root.join(name), &trash).is_ok() {
        let _ = fs::remove_dir_all(&trash);
    }

    true
}

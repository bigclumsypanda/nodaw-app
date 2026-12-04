use std::sync::atomic::{AtomicU32, Ordering};
use std::time::{Duration, Instant};

pub fn wait(word: &AtomicU32, seen: u32, timeout: Option<Duration>) {
    let deadline = timeout.map(|timeout| Instant::now() + timeout);

    while word.load(Ordering::Acquire) == seen {
        if deadline.is_some_and(|deadline| Instant::now() >= deadline) {
            return;
        }

        std::thread::sleep(Duration::from_micros(100));
    }
}

#[cfg(not(target_os = "macos"))]
pub struct Doorbell;

#[cfg(not(target_os = "macos"))]
impl Doorbell {
    pub fn for_ring(_path: &std::path::Path, _bell: &str) -> std::io::Result<Self> {
        Ok(Self)
    }

    pub fn wait(&self, word: &AtomicU32, seen: u32, timeout: Option<Duration>) {
        wait(word, seen, timeout);
    }

    pub fn wake(&self, _word: &AtomicU32) {}
}

#[cfg(not(target_os = "macos"))]
pub fn prepare() {}

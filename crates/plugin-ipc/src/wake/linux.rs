// Not FUTEX_PRIVATE: the word lives in memory shared with another process.

use std::sync::atomic::AtomicU32;
use std::time::Duration;

use rustix::thread::futex;

pub struct Doorbell;

impl Doorbell {
    pub fn for_ring(_path: &std::path::Path, _bell: &str) -> std::io::Result<Self> {
        Ok(Self)
    }

    pub fn wait(&self, word: &AtomicU32, seen: u32, timeout: Option<Duration>) {
        let timeout = timeout.map(|timeout| rustix::time::Timespec {
            tv_sec: timeout.as_secs() as i64,
            tv_nsec: i64::from(timeout.subsec_nanos()),
        });

        let _ = futex::wait(word, futex::Flags::empty(), seen, timeout.as_ref());
    }

    pub fn wake(&self, word: &AtomicU32) {
        let _ = futex::wake(word, futex::Flags::empty(), i32::MAX as u32);
    }
}

pub fn prepare() {}

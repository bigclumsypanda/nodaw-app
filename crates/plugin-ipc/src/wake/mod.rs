use std::sync::atomic::AtomicU32;
use std::time::Duration;

#[cfg_attr(target_os = "linux", path = "linux.rs")]
#[cfg_attr(target_os = "macos", path = "macos.rs")]
#[cfg_attr(windows, path = "windows.rs")]
#[cfg_attr(
    not(any(target_os = "linux", target_os = "macos", windows)),
    path = "poll.rs"
)]
mod sys;

#[cfg(target_os = "macos")]
mod poll;

pub struct Bells {
    request: sys::Doorbell,
    done: sys::Doorbell,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Bell {
    Request,
    Done,
}

impl Bells {
    pub fn for_ring(path: &std::path::Path) -> std::io::Result<Self> {
        Ok(Self {
            request: sys::Doorbell::for_ring(path, "request")?,
            done: sys::Doorbell::for_ring(path, "done")?,
        })
    }

    pub fn wait(&self, bell: Bell, word: &AtomicU32, seen: u32, timeout: Option<Duration>) {
        self.doorbell(bell).wait(word, seen, timeout);
    }

    pub fn wake(&self, bell: Bell, word: &AtomicU32) {
        self.doorbell(bell).wake(word);
    }

    fn doorbell(&self, bell: Bell) -> &sys::Doorbell {
        match bell {
            Bell::Request => &self.request,
            Bell::Done => &self.done,
        }
    }
}

pub fn prepare() {
    sys::prepare();
}

#[cfg(target_os = "linux")]
pub fn monotonic_ns() -> u64 {
    let now = rustix::time::clock_gettime(rustix::time::ClockId::Monotonic);

    now.tv_sec as u64 * 1_000_000_000 + now.tv_nsec as u64
}

#[cfg(not(target_os = "linux"))]
pub fn monotonic_ns() -> u64 {
    static ORIGIN: std::sync::OnceLock<std::time::Instant> = std::sync::OnceLock::new();

    ORIGIN
        .get_or_init(std::time::Instant::now)
        .elapsed()
        .as_nanos() as u64
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::Ordering;
    use std::sync::Arc;
    use std::time::Instant;

    #[test]
    fn a_wake_ends_the_wait_long_before_its_timeout() {
        let dir = std::env::temp_dir().join(format!("nodaw-wake-{}", std::process::id()));
        let waiter = Bells::for_ring(&dir.join("test.ring")).expect("bells");
        let ringer = Bells::for_ring(&dir.join("test.ring")).expect("same bells");
        let word = Arc::new(AtomicU32::new(0));
        let rung = word.clone();

        let ringing = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(50));
            rung.fetch_add(1, Ordering::Release);
            ringer.wake(Bell::Request, &rung);
        });
        let started = Instant::now();

        waiter.wait(Bell::Request, &word, 0, Some(Duration::from_secs(5)));
        ringing.join().expect("ringer");

        assert_eq!(word.load(Ordering::Acquire), 1);
        assert!(
            started.elapsed() < Duration::from_secs(2),
            "woken, not timed out"
        );
    }
}

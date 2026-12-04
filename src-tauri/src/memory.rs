// glibc keeps freed pages in its per-thread arenas, so the heap is trimmed after heavy transient work.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Once;
use std::thread;
use std::time::Duration;

const TRIM_POLL: Duration = Duration::from_secs(2);

static PENDING: AtomicBool = AtomicBool::new(false);
static TRIMMER: Once = Once::new();

pub fn release_soon() {
    PENDING.store(true, Ordering::Release);
    TRIMMER.call_once(|| {
        let _ = thread::Builder::new()
            .name("nodaw-memory-trim".into())
            .spawn(|| loop {
                thread::sleep(TRIM_POLL);

                if PENDING.swap(false, Ordering::AcqRel) {
                    trim();
                }
            });
    });
}

#[cfg(all(target_os = "linux", target_env = "gnu"))]
fn trim() {
    // SAFETY: malloc_trim only returns free heap pages to the kernel.
    unsafe {
        libc::malloc_trim(0);
    }
}

#[cfg(not(all(target_os = "linux", target_env = "gnu")))]
fn trim() {}

// Windows: the smaller of free physical memory and commit left; without a page file commit runs out first (helpers commit up front).
#[cfg(windows)]
pub fn available_bytes() -> Option<u64> {
    use windows_sys::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};

    let mut status = MEMORYSTATUSEX {
        dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32,
        ..Default::default()
    };

    // SAFETY: fills the caller's struct, whose length field is set.
    (unsafe { GlobalMemoryStatusEx(&mut status) } != 0)
        .then(|| status.ullAvailPhys.min(status.ullAvailPageFile))
}

#[cfg(not(windows))]
pub fn available_bytes() -> Option<u64> {
    let text = std::fs::read_to_string("/proc/meminfo").ok()?;
    let line = text
        .lines()
        .find(|line| line.starts_with("MemAvailable:"))?;
    let kib: u64 = line.split_whitespace().nth(1)?.parse().ok()?;

    Some(kib * 1024)
}

#[cfg(windows)]
pub fn total_bytes() -> Option<u64> {
    use windows_sys::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};

    let mut status = MEMORYSTATUSEX {
        dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32,
        ..Default::default()
    };

    // SAFETY: fills the caller's struct, whose length field is set.
    (unsafe { GlobalMemoryStatusEx(&mut status) } != 0).then_some(status.ullTotalPhys)
}

#[cfg(not(windows))]
pub fn total_bytes() -> Option<u64> {
    let text = std::fs::read_to_string("/proc/meminfo").ok()?;
    let line = text.lines().find(|line| line.starts_with("MemTotal:"))?;
    let kib: u64 = line.split_whitespace().nth(1)?.parse().ok()?;

    Some(kib * 1024)
}

#[cfg(test)]
mod tests {
    #[test]
    fn available_memory_is_known_on_linux_and_windows() {
        if cfg!(any(target_os = "linux", windows)) {
            assert!(super::available_bytes().is_some_and(|bytes| bytes > 0));
            assert!(super::total_bytes()
                .is_some_and(|total| total >= super::available_bytes().unwrap_or(0)));
        }
    }
}

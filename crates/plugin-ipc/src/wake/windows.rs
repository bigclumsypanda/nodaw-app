use std::sync::atomic::{AtomicU32, Ordering};
use std::time::{Duration, Instant};

use windows_sys::Win32::Foundation::{CloseHandle, HANDLE, WAIT_FAILED};
use windows_sys::Win32::System::Threading::{
    CreateEventW, SetEvent, WaitForSingleObject, INFINITE,
};

pub struct Doorbell(HANDLE);

// SAFETY: an event handle may be used and closed from any thread.
unsafe impl Send for Doorbell {}
unsafe impl Sync for Doorbell {}

impl Doorbell {
    pub fn for_ring(path: &std::path::Path, bell: &str) -> std::io::Result<Self> {
        let file = path
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default();
        let plain: String = file
            .chars()
            .map(|character| {
                if character.is_ascii_alphanumeric() {
                    character
                } else {
                    '-'
                }
            })
            .collect();
        let name: Vec<u16> = format!("Local\\nodaw-ring-{plain}-{bell}")
            .encode_utf16()
            .chain(Some(0))
            .collect();
        // SAFETY: a NUL-terminated name; auto-reset, initially unsignalled.
        let handle = unsafe { CreateEventW(std::ptr::null(), 0, 0, name.as_ptr()) };

        if handle.is_null() {
            return Err(std::io::Error::last_os_error());
        }

        Ok(Self(handle))
    }

    pub fn wait(&self, word: &AtomicU32, seen: u32, timeout: Option<Duration>) {
        let deadline = timeout.map(|timeout| Instant::now() + timeout);

        while word.load(Ordering::Acquire) == seen {
            let milliseconds = match deadline {
                None => INFINITE,
                Some(deadline) => {
                    let left = deadline.saturating_duration_since(Instant::now());

                    if left.is_zero() {
                        return;
                    }

                    left.as_micros()
                        .div_ceil(1_000)
                        .min(u128::from(INFINITE - 1)) as u32
                }
            };

            // SAFETY: a live event handle.
            if unsafe { WaitForSingleObject(self.0, milliseconds) } == WAIT_FAILED {
                std::thread::sleep(Duration::from_micros(100));
            }
        }
    }

    pub fn wake(&self, _word: &AtomicU32) {
        // SAFETY: a live event handle.
        unsafe {
            SetEvent(self.0);
        }
    }
}

pub fn prepare() {}

impl Drop for Doorbell {
    fn drop(&mut self) {
        // SAFETY: the handle is owned and closed once.
        unsafe {
            CloseHandle(self.0);
        }
    }
}

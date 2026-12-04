// os_sync_wait_on_address needs macOS 14.4+, resolved at run time so older systems keep polling. Checked on macOS arm64 only.

use std::ffi::{c_int, c_void};
use std::sync::atomic::AtomicU32;
use std::sync::OnceLock;
use std::time::Duration;

const SHARED: u32 = 1;
const MACH_ABSOLUTE_TIME: u32 = 32;

type Wait = unsafe extern "C" fn(*mut c_void, u64, usize, u32) -> c_int;
type WaitWithTimeout = unsafe extern "C" fn(*mut c_void, u64, usize, u32, u32, u64) -> c_int;
type Wake = unsafe extern "C" fn(*mut c_void, usize, u32) -> c_int;

pub struct Doorbell;

impl Doorbell {
    pub fn for_ring(_path: &std::path::Path, _bell: &str) -> std::io::Result<Self> {
        Ok(Self)
    }

    pub fn wait(&self, word: &AtomicU32, seen: u32, timeout: Option<Duration>) {
        match calls() {
            Some(calls) => calls.wait(word, seen, timeout),
            None => super::poll::wait(word, seen, timeout),
        }
    }

    pub fn wake(&self, word: &AtomicU32) {
        if let Some(calls) = calls() {
            calls.wake(word);
        }
    }
}

pub fn prepare() {
    let _ = calls();
}

struct Calls {
    wait: Wait,
    wait_with_timeout: WaitWithTimeout,
    wake_all: Wake,
}

fn calls() -> Option<&'static Calls> {
    static CALLS: OnceLock<Option<Calls>> = OnceLock::new();

    CALLS
        .get_or_init(|| {
            // SAFETY: the names are NUL-terminated and the found symbols
            // have the signatures of <os/os_sync_wait_on_address.h>.
            unsafe {
                let find = |name: &[u8]| libc::dlsym(libc::RTLD_DEFAULT, name.as_ptr().cast());
                let (wait, timed, wake) = (
                    find(b"os_sync_wait_on_address\0"),
                    find(b"os_sync_wait_on_address_with_timeout\0"),
                    find(b"os_sync_wake_by_address_all\0"),
                );

                (!wait.is_null() && !timed.is_null() && !wake.is_null()).then(|| Calls {
                    wait: std::mem::transmute::<*mut c_void, Wait>(wait),
                    wait_with_timeout: std::mem::transmute::<*mut c_void, WaitWithTimeout>(timed),
                    wake_all: std::mem::transmute::<*mut c_void, Wake>(wake),
                })
            }
        })
        .as_ref()
}

impl Calls {
    fn wait(&self, word: &AtomicU32, seen: u32, timeout: Option<Duration>) {
        let address = word.as_ptr().cast::<c_void>();
        let size = std::mem::size_of::<u32>();

        // SAFETY: `word` is a live, aligned 4-byte atomic in the shared mapping.
        unsafe {
            match timeout {
                None => {
                    (self.wait)(address, u64::from(seen), size, SHARED);
                }
                Some(timeout) if timeout.is_zero() => {}
                Some(timeout) => {
                    (self.wait_with_timeout)(
                        address,
                        u64::from(seen),
                        size,
                        SHARED,
                        MACH_ABSOLUTE_TIME,
                        u64::try_from(timeout.as_nanos()).unwrap_or(u64::MAX),
                    );
                }
            }
        }
    }

    fn wake(&self, word: &AtomicU32) {
        // SAFETY: as in `wait`; waking with no waiter is harmless.
        unsafe {
            (self.wake_all)(word.as_ptr().cast(), std::mem::size_of::<u32>(), SHARED);
        }
    }
}

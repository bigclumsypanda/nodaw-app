#[cfg(target_os = "linux")]
use std::sync::atomic::AtomicI32;
use std::sync::atomic::{AtomicBool, Ordering};

#[cfg(target_os = "linux")]
static RTKIT_THREAD: AtomicI32 = AtomicI32::new(0);
static DEMOTED: AtomicBool = AtomicBool::new(false);

// Above normal threads, below PipeWire's own (88) and the kernel's IRQ threads (50).
#[cfg(target_os = "linux")]
const REALTIME_PRIORITY: i32 = 10;

#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Promotion {
    Direct,
    Rtkit,
}

pub fn current_thread_id() -> i32 {
    #[cfg(target_os = "linux")]
    {
        // SAFETY: `gettid` has no arguments and cannot fail.
        unsafe { libc::syscall(libc::SYS_gettid) as i32 }
    }

    #[cfg(not(target_os = "linux"))]
    {
        0
    }
}

pub fn demoted() -> bool {
    DEMOTED.load(Ordering::Relaxed)
}

#[cfg(target_os = "linux")]
pub fn promote(tid: i32) -> Result<Promotion, String> {
    let pid = std::process::id() as i32;

    if direct(pid, tid)? {
        return Ok(Promotion::Direct);
    }

    guard::install()?;
    RTKIT_THREAD.store(tid, Ordering::Relaxed);
    DEMOTED.store(false, Ordering::Relaxed);
    rtkit::promote(pid, tid).map(|()| Promotion::Rtkit)
}

#[cfg(target_os = "linux")]
pub fn promote_helper(pid: i32, tid: i32) -> Result<Promotion, String> {
    if direct(pid, tid)? {
        return Ok(Promotion::Direct);
    }

    Err("the user's limits allow no realtime priority (RealtimeKit is used for NoDAW's own callback only)".into())
}

// `tid` must be a thread of `pid`: a reused thread id must not promote another process.
#[cfg(target_os = "linux")]
fn direct(pid: i32, tid: i32) -> Result<bool, String> {
    if tid <= 0 || !std::path::Path::new(&format!("/proc/{pid}/task/{tid}")).exists() {
        return Err("no such audio thread".into());
    }

    let param = libc::sched_param {
        sched_priority: REALTIME_PRIORITY,
    };

    // SAFETY: plain syscall on a thread id; a thread that is gone yields ESRCH.
    Ok(unsafe {
        libc::sched_setscheduler(tid, libc::SCHED_FIFO | libc::SCHED_RESET_ON_FORK, &param)
    } == 0)
}

#[cfg(not(target_os = "linux"))]
pub fn promote(_tid: i32) -> Result<Promotion, String> {
    Err("realtime promotion is implemented on Linux only".into())
}

#[cfg(not(target_os = "linux"))]
pub fn promote_helper(_pid: i32, _tid: i32) -> Result<Promotion, String> {
    Err("realtime promotion is implemented on Linux only".into())
}

#[cfg(target_os = "linux")]
mod guard {
    use std::sync::atomic::Ordering;
    use std::sync::OnceLock;

    pub fn install() -> Result<(), String> {
        static INSTALLED: OnceLock<Result<(), String>> = OnceLock::new();

        INSTALLED
            .get_or_init(|| {
                // SAFETY: a zeroed sigaction with a plain handler; the
                // handler only makes async-signal-safe syscalls and stores atomics.
                unsafe {
                    let mut action: libc::sigaction = std::mem::zeroed();

                    action.sa_sigaction = on_cpu_limit as extern "C" fn(libc::c_int) as usize;
                    action.sa_flags = libc::SA_RESTART;
                    libc::sigemptyset(&mut action.sa_mask);

                    if libc::sigaction(libc::SIGXCPU, &action, std::ptr::null_mut()) != 0 {
                        return Err(format!(
                            "cannot guard realtime CPU time: {}",
                            std::io::Error::last_os_error()
                        ));
                    }
                }

                Ok(())
            })
            .clone()
    }

    // Signal handler: must stay async-signal-safe (one syscall and atomic stores).
    extern "C" fn on_cpu_limit(_signal: libc::c_int) {
        let tid = super::RTKIT_THREAD.swap(0, Ordering::Relaxed);

        if tid > 0 {
            let param = libc::sched_param { sched_priority: 0 };

            // SAFETY: plain syscall; lowering priority needs no privilege.
            unsafe { libc::sched_setscheduler(tid, libc::SCHED_OTHER, &param) };
            super::DEMOTED.store(true, Ordering::Relaxed);
        }
    }
}

#[cfg(target_os = "linux")]
mod rtkit {
    use zbus::blocking::Connection;

    const SERVICE: &str = "org.freedesktop.RealtimeKit1";
    const PATH: &str = "/org/freedesktop/RealtimeKit1";

    pub fn promote(pid: i32, tid: i32) -> Result<(), String> {
        let connection = Connection::system().map_err(|error| format!("no system bus: {error}"))?;
        let max_priority: i32 = property(&connection, "MaxRealtimePriority")?;
        let max_rttime: i64 = property(&connection, "RTTimeUSecMax")?;

        limit_rttime(pid, max_rttime)?;
        connection
            .call_method(
                Some(SERVICE),
                PATH,
                Some(SERVICE),
                "MakeThreadRealtimeWithPID",
                &(
                    pid as u64,
                    tid as u64,
                    super::REALTIME_PRIORITY.min(max_priority).max(1) as u32,
                ),
            )
            .map(|_| ())
            .map_err(|error| format!("RealtimeKit refused: {error}"))
    }

    fn property<T>(connection: &Connection, name: &str) -> Result<T, String>
    where
        T: TryFrom<zbus::zvariant::OwnedValue>,
    {
        let reply = connection
            .call_method(
                Some(SERVICE),
                PATH,
                Some("org.freedesktop.DBus.Properties"),
                "Get",
                &(SERVICE, name),
            )
            .map_err(|error| format!("RealtimeKit unavailable: {error}"))?;
        let value: zbus::zvariant::OwnedValue = reply
            .body()
            .deserialize()
            .map_err(|error| format!("RealtimeKit {name}: {error}"))?;

        T::try_from(value).map_err(|_| format!("RealtimeKit {name} has an unexpected type"))
    }

    // Hard cap at RealtimeKit's max (else it refuses), soft cap at 3/4 so SIGXCPU demotes before the hard cap kills.
    fn limit_rttime(pid: i32, max_rttime: i64) -> Result<(), String> {
        let limit = max_rttime.max(4) as libc::rlim_t;
        let wanted = libc::rlimit {
            rlim_cur: limit / 4 * 3,
            rlim_max: limit,
        };

        // SAFETY: prlimit on our own process; the pointers are valid.
        if unsafe { libc::prlimit(pid, libc::RLIMIT_RTTIME, &wanted, std::ptr::null_mut()) } == 0 {
            return Ok(());
        }

        Err(format!(
            "cannot limit realtime CPU time: {}",
            std::io::Error::last_os_error()
        ))
    }
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::*;

    #[test]
    fn reads_the_calling_thread_id_and_refuses_a_missing_thread() {
        assert!(current_thread_id() > 0);
        assert!(promote(0).is_err());
        assert!(
            promote_helper(std::process::id() as i32, i32::MAX).is_err(),
            "not a thread of the process"
        );
        assert!(!demoted());
    }

    #[test]
    fn the_cpu_limit_signal_drops_the_callback_thread_to_normal_scheduling() {
        guard::install().expect("guard");
        RTKIT_THREAD.store(current_thread_id(), Ordering::Relaxed);

        // SAFETY: raising a signal the guard handles.
        unsafe { libc::raise(libc::SIGXCPU) };

        assert!(demoted());
        assert_eq!(RTKIT_THREAD.load(Ordering::Relaxed), 0);
        DEMOTED.store(false, Ordering::Relaxed);
    }
}

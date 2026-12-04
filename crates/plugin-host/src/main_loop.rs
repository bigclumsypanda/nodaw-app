use std::sync::mpsc::{Receiver, RecvTimeoutError};
use std::time::Duration;

const SLICE: Duration = Duration::from_millis(10);

#[cfg(target_os = "macos")]
thread_local! {
    static APPLICATION: std::cell::RefCell<Option<objc2::rc::Retained<objc2_app_kit::NSApplication>>> =
        const { std::cell::RefCell::new(None) };
}

#[cfg(target_os = "macos")]
const STUCK_FETCH: Duration = Duration::from_secs(10);

#[cfg(target_os = "macos")]
static FETCHING_SINCE: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

#[cfg(target_os = "macos")]
static CLOCK: std::sync::OnceLock<std::time::Instant> = std::sync::OnceLock::new();

#[cfg(target_os = "macos")]
fn now_ms() -> u64 {
    CLOCK
        .get_or_init(std::time::Instant::now)
        .elapsed()
        .as_millis() as u64
        + 1
}

#[cfg(target_os = "macos")]
pub fn start_application(main: objc2::MainThreadMarker) {
    APPLICATION.with_borrow_mut(|application| {
        if application.is_none() {
            *application = Some(crate::window::application(main));
            watch_fetches();
        }
    });
}

#[cfg(target_os = "macos")]
fn watch_fetches() {
    use std::sync::atomic::Ordering;

    let spawned = std::thread::Builder::new()
        .name("editor-watch".into())
        .spawn(|| loop {
            std::thread::sleep(Duration::from_millis(500));

            let since = FETCHING_SINCE.load(Ordering::Acquire);

            if since != 0 && now_ms().saturating_sub(since) > STUCK_FETCH.as_millis() as u64 {
                eprintln!(
                    "nodaw-plugin-host: the plugin's editor has held the main thread for over {} s; the helper ends",
                    STUCK_FETCH.as_secs()
                );
                crate::finish(70);
            }
        });

    if let Err(error) = spawned {
        eprintln!("nodaw-plugin-host: cannot watch the editor's main thread: {error}");
    }
}

pub struct Waker {
    #[cfg(target_os = "macos")]
    source: core_foundation::runloop::CFRunLoopSourceRef,
}

// SAFETY: `CFRunLoopSourceSignal` and `CFRunLoopWakeUp` may be called from any
// thread; the source lives as long as the process.
#[cfg(target_os = "macos")]
unsafe impl Send for Waker {}
#[cfg(target_os = "macos")]
unsafe impl Sync for Waker {}

impl Waker {
    pub fn wake(&self) {
        #[cfg(target_os = "macos")]
        // SAFETY: see the `Send` impl.
        unsafe {
            core_foundation::runloop::CFRunLoopSourceSignal(self.source);
            core_foundation::runloop::CFRunLoopWakeUp(core_foundation::runloop::CFRunLoopGetMain());
        }
    }
}

pub fn waker() -> &'static Waker {
    static WAKER: std::sync::OnceLock<Waker> = std::sync::OnceLock::new();

    WAKER.get_or_init(|| {
        #[cfg(target_os = "macos")]
        {
            use core_foundation::runloop::{
                kCFRunLoopDefaultMode, CFRunLoopAddSource, CFRunLoopGetMain,
                CFRunLoopSourceContext, CFRunLoopSourceCreate,
            };

            extern "C" fn perform(_info: *const std::ffi::c_void) {}

            let mut context = CFRunLoopSourceContext {
                version: 0,
                info: std::ptr::null_mut(),
                retain: None,
                release: None,
                copyDescription: None,
                equal: None,
                hash: None,
                schedule: None,
                cancel: None,
                perform,
            };

            // SAFETY: a version-0 source with a no-op callback, added to the
            // main run loop once and never released.
            let source = unsafe {
                let source = CFRunLoopSourceCreate(std::ptr::null(), 0, &mut context);

                CFRunLoopAddSource(CFRunLoopGetMain(), source, kCFRunLoopDefaultMode);
                source
            };

            Waker { source }
        }

        #[cfg(not(target_os = "macos"))]
        Waker {}
    })
}

#[cfg(target_os = "macos")]
pub fn next<T>(incoming: &Receiver<T>) -> Result<T, RecvTimeoutError> {
    use core_foundation::runloop::{kCFRunLoopDefaultMode, CFRunLoop, CFRunLoopRunResult};
    use std::sync::mpsc::TryRecvError;
    use std::time::Instant;

    let deadline = Instant::now() + SLICE;
    let application = APPLICATION.with_borrow(Clone::clone);

    loop {
        match incoming.try_recv() {
            Ok(message) => return Ok(message),
            Err(TryRecvError::Disconnected) => return Err(RecvTimeoutError::Disconnected),
            Err(TryRecvError::Empty) => {}
        }

        let left = deadline.saturating_duration_since(Instant::now());

        if left.is_zero() {
            return Err(RecvTimeoutError::Timeout);
        }

        if let Some(application) = &application {
            pump(application, left.min(Duration::from_millis(1)));

            continue;
        }

        waker();

        // SAFETY: called on the main thread, where the run loop belongs.
        let result = CFRunLoop::run_in_mode(unsafe { kCFRunLoopDefaultMode }, left, true);

        if matches!(result, CFRunLoopRunResult::Finished) {
            return incoming.recv_timeout(left);
        }
    }
}

#[cfg(target_os = "macos")]
fn pump(application: &objc2_app_kit::NSApplication, turn: Duration) {
    use objc2_app_kit::NSEventMask;
    use objc2_foundation::{NSDate, NSDefaultRunLoopMode};

    let until = NSDate::dateWithTimeIntervalSinceNow(turn.as_secs_f64());

    // SAFETY: the mode is a constant of Foundation.
    let mode = unsafe { NSDefaultRunLoopMode };

    let fetch = || {
        FETCHING_SINCE.store(now_ms(), std::sync::atomic::Ordering::Release);

        let event = application.nextEventMatchingMask_untilDate_inMode_dequeue(
            NSEventMask::Any,
            Some(&until),
            mode,
            true,
        );

        FETCHING_SINCE.store(0, std::sync::atomic::Ordering::Release);
        event
    };

    while let Some(event) = fetch() {
        application.sendEvent(&event);
    }

    application.updateWindows();
}

#[cfg(not(target_os = "macos"))]
pub fn next<T>(incoming: &Receiver<T>) -> Result<T, RecvTimeoutError> {
    incoming.recv_timeout(SLICE)
}

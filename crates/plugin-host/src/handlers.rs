use std::cell::{Cell, RefCell};
use std::ffi::CStr;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::SyncSender;
use std::thread::ThreadId;
use std::time::{Duration, Instant};

use clack_extensions::audio_ports::{AudioPortRescanFlags, HostAudioPortsImpl};
use clack_extensions::gui::{GuiSize, HostGuiImpl};
use clack_extensions::latency::HostLatencyImpl;
use clack_extensions::log::{HostLogImpl, LogSeverity};
use clack_extensions::note_ports::{HostNotePortsImpl, NoteDialects, NotePortRescanFlags};
use clack_extensions::params::{
    HostParamsImplMainThread, HostParamsImplShared, ParamClearFlags, ParamRescanFlags,
};
use clack_extensions::preset_discovery::prelude::Location;
use clack_extensions::preset_discovery::HostPresetLoadImpl;
use clack_extensions::state::HostStateImpl;
use clack_extensions::tail::HostTailImpl;
use clack_extensions::thread_check::HostThreadCheckImpl;
use clack_extensions::timer::{HostTimerImpl, TimerId};
use clack_host::prelude::*;
use nodaw_plugin_ipc::control::Notice;

use crate::log_queue::LogQueue;
use crate::realtime::{self, HostCode};

const SEVERITIES: [&str; 7] = [
    "debug",
    "info",
    "warning",
    "error",
    "fatal",
    "host-misbehaving",
    "plugin-misbehaving",
];

pub fn severity_name(code: u8) -> &'static str {
    SEVERITIES.get(usize::from(code)).copied().unwrap_or("log")
}

pub struct SidecarHost;

impl HostHandlers for SidecarHost {
    type Shared<'a> = Shared;
    type MainThread<'a> = MainThread<'a>;
    type AudioProcessor<'a> = AudioProcessor<'a>;

    fn declare_extensions(builder: &mut HostExtensions<Self>, _shared: &Self::Shared<'_>) {
        use clack_extensions::{
            audio_ports::HostAudioPorts, gui::HostGui, latency::HostLatency, log::HostLog,
            note_ports::HostNotePorts, params::HostParams, preset_discovery::HostPresetLoad,
            state::HostState, tail::HostTail, thread_check::HostThreadCheck, timer::HostTimer,
        };

        #[cfg(unix)]
        builder.register::<clack_extensions::posix_fd::HostPosixFd>();

        builder
            .register::<HostLog>()
            .register::<HostThreadCheck>()
            .register::<HostParams>()
            .register::<HostState>()
            .register::<HostLatency>()
            .register::<HostTail>()
            .register::<HostTimer>()
            .register::<HostPresetLoad>()
            .register::<HostAudioPorts>()
            .register::<HostNotePorts>()
            .register::<HostGui>();
    }
}

pub struct Shared {
    main_thread: ThreadId,
    pub callback_requested: AtomicBool,
    pub restart_requested: AtomicBool,
    pub flush_requested: AtomicBool,
    pub tail_changed: AtomicBool,
    pub latency_changed: AtomicBool,
    pub params_rescanned: AtomicBool,
    pub gui_closed: AtomicBool,
    pub gui_resize: AtomicU64,
    pub logs: LogQueue,
    notices: SyncSender<Notice>,
}

impl Shared {
    pub fn new(notices: SyncSender<Notice>) -> Self {
        Self {
            main_thread: std::thread::current().id(),
            callback_requested: AtomicBool::new(false),
            restart_requested: AtomicBool::new(false),
            flush_requested: AtomicBool::new(false),
            tail_changed: AtomicBool::new(false),
            latency_changed: AtomicBool::new(false),
            params_rescanned: AtomicBool::new(false),
            gui_closed: AtomicBool::new(false),
            gui_resize: AtomicU64::new(0),
            logs: LogQueue::new(),
            notices,
        }
    }

    pub fn notify(&self, notice: Notice) {
        let _ = self.notices.try_send(notice);
    }

    fn on_main_thread(&self) -> bool {
        std::thread::current().id() == self.main_thread
    }
}

impl SharedHandler<'_> for Shared {
    fn request_restart(&self) {
        self.restart_requested.store(true, Ordering::Release);
    }

    fn request_process(&self) {}

    fn request_callback(&self) {
        self.callback_requested.store(true, Ordering::Release);
    }
}

impl HostLogImpl for Shared {
    fn log(&self, severity: LogSeverity, message: &str) {
        let _host = HostCode::enter();

        if self.on_main_thread() {
            self.notify(Notice::Log {
                severity: severity_name(severity as u8).into(),
                message: message.into(),
            });

            return;
        }

        self.logs.push(severity as u8, message);
    }
}

impl HostGuiImpl for Shared {
    fn resize_hints_changed(&self) {}

    fn request_resize(&self, new_size: GuiSize) -> Result<(), HostError> {
        self.gui_resize
            .store(new_size.pack_to_u64().max(1), Ordering::Release);

        Ok(())
    }

    fn request_show(&self) -> Result<(), HostError> {
        Ok(())
    }

    fn request_hide(&self) -> Result<(), HostError> {
        Ok(())
    }

    fn closed(&self, _was_destroyed: bool) {
        self.gui_closed.store(true, Ordering::Release);
    }
}

impl HostThreadCheckImpl for Shared {
    fn is_main_thread(&self) -> bool {
        self.on_main_thread()
    }

    fn is_audio_thread(&self) -> bool {
        realtime::is_audio_thread()
    }
}

impl HostParamsImplShared for Shared {
    fn request_flush(&self) {
        self.flush_requested.store(true, Ordering::Release);
    }
}

struct Timer {
    id: u32,
    period: Duration,
    next: Instant,
}

pub struct MainThread<'a> {
    shared: &'a Shared,
    timers: RefCell<Vec<Timer>>,
    next_timer: Cell<u32>,
    #[cfg(unix)]
    fds: RefCell<
        Vec<(
            std::os::unix::io::RawFd,
            clack_extensions::posix_fd::FdFlags,
        )>,
    >,
}

impl<'a> MainThread<'a> {
    pub fn new(shared: &'a Shared) -> Self {
        Self {
            shared,
            timers: RefCell::new(Vec::new()),
            next_timer: Cell::new(1),
            #[cfg(unix)]
            fds: RefCell::new(Vec::new()),
        }
    }

    #[cfg(unix)]
    pub fn fds(
        &self,
    ) -> Vec<(
        std::os::unix::io::RawFd,
        clack_extensions::posix_fd::FdFlags,
    )> {
        self.fds.borrow().clone()
    }

    pub fn due_timers(&self) -> Vec<TimerId> {
        let now = Instant::now();
        let mut due = Vec::new();

        for timer in self.timers.borrow_mut().iter_mut() {
            if timer.next <= now {
                due.push(TimerId(timer.id));
                timer.next = now + timer.period;
            }
        }

        due
    }
}

impl<'a> MainThreadHandler<'a> for MainThread<'a> {}

impl HostParamsImplMainThread for MainThread<'_> {
    fn rescan(&self, _flags: ParamRescanFlags) {
        self.shared.params_rescanned.store(true, Ordering::Release);
    }

    fn clear(&self, param_id: ClapId, _flags: ParamClearFlags) {
        self.shared
            .notify(Notice::ParamCleared { id: param_id.get() });
    }
}

impl HostStateImpl for MainThread<'_> {
    fn mark_dirty(&self) {
        self.shared.notify(Notice::StateDirty);
    }
}

impl HostLatencyImpl for MainThread<'_> {
    fn changed(&self) {
        self.shared.latency_changed.store(true, Ordering::Release);
    }
}

impl HostTimerImpl for MainThread<'_> {
    fn register_timer(&self, period_ms: u32) -> Result<TimerId, HostError> {
        let id = self.next_timer.get();
        let period = Duration::from_millis(u64::from(period_ms.max(33)));

        self.next_timer.set(id + 1);
        self.timers.borrow_mut().push(Timer {
            id,
            period,
            next: Instant::now() + period,
        });

        Ok(TimerId(id))
    }

    fn unregister_timer(&self, timer_id: TimerId) -> Result<(), HostError> {
        self.timers
            .borrow_mut()
            .retain(|timer| timer.id != timer_id.0);

        Ok(())
    }
}

#[cfg(unix)]
impl clack_extensions::posix_fd::HostPosixFdImpl for MainThread<'_> {
    fn register_fd(
        &self,
        fd: std::os::unix::io::RawFd,
        flags: clack_extensions::posix_fd::FdFlags,
    ) -> Result<(), HostError> {
        let mut fds = self.fds.borrow_mut();

        if fds.len() >= 64 || fds.iter().any(|(known, _)| *known == fd) {
            return Err(HostError::Message("cannot watch this file descriptor"));
        }

        fds.push((fd, flags));

        Ok(())
    }

    fn modify_fd(
        &self,
        fd: std::os::unix::io::RawFd,
        flags: clack_extensions::posix_fd::FdFlags,
    ) -> Result<(), HostError> {
        let mut fds = self.fds.borrow_mut();
        let entry = fds
            .iter_mut()
            .find(|(known, _)| *known == fd)
            .ok_or(HostError::Message("unknown file descriptor"))?;

        entry.1 = flags;

        Ok(())
    }

    fn unregister_fd(&self, fd: std::os::unix::io::RawFd) -> Result<(), HostError> {
        self.fds.borrow_mut().retain(|(known, _)| *known != fd);

        Ok(())
    }
}

impl HostPresetLoadImpl for MainThread<'_> {
    fn on_error(
        &self,
        _location: Location,
        _key: Option<&CStr>,
        os_error: i32,
        message: Option<&CStr>,
    ) {
        let message = message
            .map(|message| message.to_string_lossy().into_owned())
            .unwrap_or_default();

        self.shared.notify(Notice::Log {
            severity: "error".into(),
            message: format!("preset load failed ({os_error}): {message}"),
        });
    }

    fn loaded(&self, _location: Location, _key: Option<&CStr>) {}
}

impl HostAudioPortsImpl for MainThread<'_> {
    fn is_rescan_flag_supported(&self, _flag: AudioPortRescanFlags) -> bool {
        true
    }

    fn rescan(&self, _flags: AudioPortRescanFlags) {
        self.shared.restart_requested.store(true, Ordering::Release);
    }
}

impl HostNotePortsImpl for MainThread<'_> {
    fn supported_dialects(&self) -> NoteDialects {
        NoteDialects::CLAP | NoteDialects::MIDI
    }

    fn rescan(&self, _flags: NotePortRescanFlags) {
        self.shared.restart_requested.store(true, Ordering::Release);
    }
}

pub struct AudioProcessor<'a> {
    shared: &'a Shared,
}

impl<'a> AudioProcessor<'a> {
    pub fn new(shared: &'a Shared) -> Self {
        Self { shared }
    }
}

impl<'a> AudioProcessorHandler<'a> for AudioProcessor<'a> {}

impl HostTailImpl for AudioProcessor<'_> {
    fn changed(&mut self) {
        self.shared.tail_changed.store(true, Ordering::Release);
    }
}

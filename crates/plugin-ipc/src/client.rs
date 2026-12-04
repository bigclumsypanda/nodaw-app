use std::io::{self, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, ChildStdout, Command as Process, ExitStatus, Stdio};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::mpsc::{sync_channel, Receiver, RecvTimeoutError, SyncSender, TrySendError};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

use crate::control::{
    read_line_bounded, Command, Notice, Outgoing, ParamInfo, Reply, MAX_MESSAGE, NOTICE_QUEUE,
};
use crate::ring::{RingControl, RingProducer, MAX_BLOCK};

mod scan;

pub use scan::{
    fingerprint, folders_fingerprint, scan, scan_with, BlockEntry, Blocklist, ScanError,
};

#[derive(Debug, Serialize, Deserialize)]
pub struct Request {
    pub request: u64,
    #[serde(flatten)]
    pub command: Command,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Answer {
    pub request: u64,
    #[serde(flatten)]
    pub reply: Reply,
}

#[derive(Debug)]
pub enum HelperError {
    Io(io::Error),
    Timeout(Duration, &'static str),
    Closed,
    Plugin(String),
    Protocol(String),
}

impl std::fmt::Display for HelperError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            HelperError::Io(error) => write!(f, "plugin helper i/o: {error}"),
            HelperError::Timeout(timeout, command) => {
                write!(
                    f,
                    "the plugin helper did not answer `{command}` within {timeout:?}"
                )
            }
            HelperError::Closed => write!(f, "the plugin helper exited"),
            HelperError::Plugin(message) => write!(f, "plugin: {message}"),
            HelperError::Protocol(message) => write!(f, "plugin helper protocol: {message}"),
        }
    }
}

impl std::error::Error for HelperError {}

impl From<io::Error> for HelperError {
    fn from(error: io::Error) -> Self {
        HelperError::Io(error)
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Loaded {
    pub latency: u32,
    pub tail: Option<u32>,
    pub params: Vec<ParamInfo>,
    pub name: String,
    pub vendor: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Shutdown {
    Clean,
    Killed,
    AlreadyGone,
}

static RING_COUNTER: AtomicU32 = AtomicU32::new(0);

const COMMAND_QUEUE: usize = 16;
const ANSWER_QUEUE: usize = 64;

pub struct Helper {
    child: Child,
    commands: Option<SyncSender<String>>,
    answers: Receiver<Answer>,
    notices: Receiver<Notice>,
    ring: Option<RingProducer>,
    control: RingControl,
    next_id: u64,
}

impl Helper {
    pub fn spawn(binary: &Path, ring_dir: &Path) -> Result<Self, HelperError> {
        Self::start(crate::process::helper_process(binary), ring_dir)
    }

    pub fn spawn_for(
        binary: &Path,
        ring_dir: &Path,
        plugin_file: &Path,
    ) -> Result<Self, HelperError> {
        Self::start(
            crate::process::helper_process_for(binary, plugin_file),
            ring_dir,
        )
    }

    fn start(mut process: Process, ring_dir: &Path) -> Result<Self, HelperError> {
        let name = format!(
            "nodaw-plugin-{}-{}",
            std::process::id(),
            RING_COUNTER.fetch_add(1, Ordering::Relaxed)
        );
        let ring = RingProducer::create(&ring_dir.join(name))?;
        let control = match ring.control() {
            Ok(control) => control,
            Err(error) => {
                let _ = std::fs::remove_file(ring.path());

                return Err(error.into());
            }
        };
        let spawned = process
            .arg("run")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn();
        let mut child = match spawned {
            Ok(child) => {
                crate::process::contain(&child);

                child
            }
            Err(error) => {
                let _ = std::fs::remove_file(ring.path());

                return Err(error.into());
            }
        };
        let (answer_sender, answers) = sync_channel(ANSWER_QUEUE);
        let (notice_sender, notices) = sync_channel(NOTICE_QUEUE);
        let stdin = child.stdin.take().ok_or(HelperError::Closed)?;
        let stdout = child.stdout.take().ok_or(HelperError::Closed)?;
        let stderr = child.stderr.take().ok_or(HelperError::Closed)?;
        let log_sender = notice_sender.clone();
        let (commands, command_queue) = sync_channel::<String>(COMMAND_QUEUE);

        std::thread::spawn(move || write_commands(stdin, command_queue));
        std::thread::spawn(move || read_answers(stdout, answer_sender, notice_sender));
        std::thread::spawn(move || {
            let mut reader = BufReader::new(stderr);

            while let Some(Ok(line)) = read_line_bounded(&mut reader) {
                let _ = log_sender.try_send(Notice::Log {
                    severity: "helper".into(),
                    message: line,
                });
            }
        });

        Ok(Self {
            child,
            commands: Some(commands),
            answers,
            notices,
            ring: Some(ring),
            control,
            next_id: 1,
        })
    }

    pub fn request(&mut self, command: Command, timeout: Duration) -> Result<Reply, HelperError> {
        let deadline = Instant::now() + timeout;
        let name = command.name();
        let id = self.next_id;

        self.next_id += 1;

        let line = serde_json::to_string(&Request {
            request: id,
            command,
        })
        .map_err(|error| HelperError::Protocol(error.to_string()))?;

        if line.len() > MAX_MESSAGE {
            return Err(HelperError::Protocol(format!(
                "a {} byte command exceeds the control limit",
                line.len()
            )));
        }

        self.queue_line(line, deadline, timeout)?;

        loop {
            let remaining = deadline.saturating_duration_since(Instant::now());

            match self.answers.recv_timeout(remaining) {
                Ok(answer) if answer.request == id => {
                    return match answer.reply {
                        Reply::Error { message } => Err(HelperError::Plugin(message)),
                        reply => Ok(reply),
                    };
                }
                Ok(_) => continue,
                Err(RecvTimeoutError::Timeout) => return Err(HelperError::Timeout(timeout, name)),
                Err(RecvTimeoutError::Disconnected) => return Err(HelperError::Closed),
            }
        }
    }

    fn queue_line(
        &mut self,
        mut line: String,
        deadline: Instant,
        timeout: Duration,
    ) -> Result<(), HelperError> {
        let commands = self.commands.as_ref().ok_or(HelperError::Closed)?;

        loop {
            match commands.try_send(line) {
                Ok(()) => return Ok(()),
                Err(TrySendError::Disconnected(_)) => return Err(HelperError::Closed),
                Err(TrySendError::Full(back)) if Instant::now() < deadline => {
                    line = back;
                    std::thread::sleep(Duration::from_millis(1));
                }
                Err(TrySendError::Full(_)) => return Err(HelperError::Timeout(timeout, "queue")),
            }
        }
    }

    pub fn load(
        &mut self,
        file: &Path,
        plugin_id: &str,
        timeout: Duration,
    ) -> Result<Loaded, HelperError> {
        let command = Command::Load {
            path: file.to_string_lossy().into_owned(),
            plugin_id: plugin_id.into(),
            sample_rate: 48_000.0,
            max_block: MAX_BLOCK as u32,
            ring: self.control.path().to_string_lossy().into_owned(),
        };

        match self.request(command, timeout)? {
            Reply::Loaded {
                latency,
                tail,
                params,
                name,
                vendor,
            } => Ok(Loaded {
                latency,
                tail,
                params,
                name,
                vendor,
            }),
            other => Err(HelperError::Protocol(format!(
                "unexpected reply to load: {other:?}"
            ))),
        }
    }

    pub fn ring(&self) -> &RingProducer {
        self.ring.as_ref().expect("the ring producer was taken")
    }

    pub fn ring_mut(&mut self) -> &mut RingProducer {
        self.ring.as_mut().expect("the ring producer was taken")
    }

    pub fn take_ring(&mut self) -> Option<RingProducer> {
        self.ring.take()
    }

    pub fn ring_control(&self) -> &RingControl {
        &self.control
    }

    pub fn notices(&self) -> Vec<Notice> {
        self.notices.try_iter().collect()
    }

    pub fn is_running(&mut self) -> bool {
        matches!(self.child.try_wait(), Ok(None))
    }

    pub fn exit_status(&mut self) -> Option<ExitStatus> {
        self.child.try_wait().ok().flatten()
    }

    pub fn pid(&self) -> u32 {
        self.child.id()
    }

    pub fn kill(&mut self) {
        let _ = self.child.kill();
    }

    pub fn shutdown(&mut self, timeout: Duration) -> Shutdown {
        if !self.is_running() {
            return Shutdown::AlreadyGone;
        }

        let deadline = Instant::now() + timeout;

        self.control.request_stop();

        let _ = self.request(Command::Shutdown, timeout);

        while Instant::now() < deadline {
            if !self.is_running() {
                return Shutdown::Clean;
            }

            std::thread::sleep(Duration::from_millis(5));
        }

        if !self.is_running() {
            return Shutdown::Clean;
        }

        let _ = self.child.kill();
        let _ = self.child.wait();

        Shutdown::Killed
    }
}

impl Drop for Helper {
    fn drop(&mut self) {
        self.commands.take();

        if self.is_running() {
            self.control.request_stop();
            let _ = self.child.kill();
        }

        let _ = self.child.wait();
        let _ = std::fs::remove_file(self.control.path());
    }
}

fn write_commands(mut stdin: ChildStdin, queue: Receiver<String>) {
    for line in queue {
        let written = stdin
            .write_all(line.as_bytes())
            .and_then(|_| stdin.write_all(b"\n"))
            .and_then(|_| stdin.flush());

        if written.is_err() {
            return;
        }
    }
}

fn read_answers(stdout: ChildStdout, answers: SyncSender<Answer>, notices: SyncSender<Notice>) {
    let mut reader = BufReader::new(stdout);

    while let Some(line) = read_line_bounded(&mut reader) {
        let Ok(line) = line else {
            let _ = notices.try_send(Notice::Log {
                severity: "protocol".into(),
                message: "the helper sent an invalid control line".into(),
            });

            return;
        };

        if let Ok(answer) = serde_json::from_str::<Answer>(&line) {
            let _ = answers.try_send(answer);

            continue;
        }

        let notice = match serde_json::from_str::<Outgoing>(&line) {
            Ok(Outgoing::Notice(notice)) => notice,
            _ => Notice::Log {
                severity: "protocol".into(),
                message: line,
            },
        };

        let _ = notices.try_send(notice);
    }
}

pub fn cleanup_orphans(ring_dir: &Path) -> usize {
    let Ok(entries) = std::fs::read_dir(ring_dir) else {
        return 0;
    };
    let mut removed = 0;

    for entry in entries.filter_map(Result::ok) {
        let name = entry.file_name().to_string_lossy().into_owned();
        let Some(pid) = name
            .strip_prefix("nodaw-plugin-")
            .and_then(|rest| rest.split('-').next())
            .and_then(|pid| pid.parse::<u32>().ok())
        else {
            continue;
        };

        if !process_alive(pid) && std::fs::remove_file(entry.path()).is_ok() {
            removed += 1;
        }
    }

    removed
}

#[cfg(target_os = "linux")]
fn process_alive(pid: u32) -> bool {
    PathBuf::from("/proc").join(pid.to_string()).exists()
}

#[cfg(all(unix, not(target_os = "linux")))]
fn process_alive(pid: u32) -> bool {
    use rustix::process::{test_kill_process, Pid};

    let Some(pid) = i32::try_from(pid).ok().and_then(Pid::from_raw) else {
        return true;
    };

    test_kill_process(pid).map_or_else(|error| error != rustix::io::Errno::SRCH, |()| true)
}

#[cfg(windows)]
fn process_alive(pid: u32) -> bool {
    use windows_sys::Win32::Foundation::{
        CloseHandle, GetLastError, ERROR_INVALID_PARAMETER, STILL_ACTIVE,
    };
    use windows_sys::Win32::System::Threading::{
        GetExitCodeProcess, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION,
    };

    // SAFETY: plain process queries; the handle is closed before returning.
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);

        if process.is_null() {
            return GetLastError() != ERROR_INVALID_PARAMETER;
        }

        let mut code = 0u32;
        let running = GetExitCodeProcess(process, &mut code) == 0 || code == STILL_ACTIVE as u32;

        CloseHandle(process);
        running
    }
}

#[cfg(not(any(unix, windows)))]
fn process_alive(_pid: u32) -> bool {
    true
}

pub fn default_ring_dir() -> PathBuf {
    let shm = PathBuf::from("/dev/shm");

    if cfg!(target_os = "linux") && shm.is_dir() {
        shm
    } else {
        std::env::temp_dir()
    }
}

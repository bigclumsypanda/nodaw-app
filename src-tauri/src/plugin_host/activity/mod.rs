use std::time::{Duration, Instant};

#[cfg_attr(target_os = "linux", path = "linux.rs")]
#[cfg_attr(target_os = "macos", path = "macos.rs")]
#[cfg_attr(windows, path = "windows.rs")]
#[cfg_attr(
    not(any(target_os = "linux", target_os = "macos", windows)),
    path = "unmeasured.rs"
)]
mod sys;

use sys::tree_usage;
pub use sys::{app_cpu_time, tree_memory};

const BUSY_CPU: f64 = 0.15;
const BUSY_READ_BYTES_PER_SECOND: f64 = 8.0 * 1024.0 * 1024.0;

#[derive(Clone, Copy, Debug)]
struct Reading {
    at: Instant,
    cpu: Duration,
    read_bytes: u64,
    audio: Duration,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Load {
    pub cpu: bool,
    pub reads: bool,
}

pub struct Activity {
    pid: u32,
    last: Option<Reading>,
}

impl Activity {
    pub fn new(pid: u32) -> Self {
        Self { pid, last: None }
    }

    pub fn busy(&mut self, audio_ns: u64) -> Option<Load> {
        let (cpu, read_bytes) = tree_usage(self.pid)?;
        let reading = Reading {
            at: Instant::now(),
            cpu,
            read_bytes,
            audio: Duration::from_nanos(audio_ns),
        };
        let previous = self.last.replace(reading)?;
        let wall = reading.at.duration_since(previous.at).as_secs_f64();

        if wall <= 0.0 {
            return Some(Load {
                cpu: false,
                reads: false,
            });
        }

        let background = reading
            .cpu
            .saturating_sub(previous.cpu)
            .saturating_sub(reading.audio.saturating_sub(previous.audio));
        let read = reading.read_bytes.saturating_sub(previous.read_bytes) as f64;

        Some(Load {
            cpu: background.as_secs_f64() / wall > BUSY_CPU,
            reads: read / wall > BUSY_READ_BYTES_PER_SECOND,
        })
    }
}

#[cfg(all(test, any(target_os = "linux", target_os = "macos", windows)))]
mod tests {
    use super::*;

    #[test]
    fn a_busy_child_process_is_seen_and_a_sleeping_one_is_not() {
        let mut child = std::process::Command::new(std::env::current_exe().expect("test binary"))
            .args([
                "--exact",
                "plugin_host::activity::tests::spins_after_a_pause",
                "--ignored",
                "--nocapture",
            ])
            .env("NODAW_ACTIVITY_SPIN", "1")
            .stdout(std::process::Stdio::null())
            .spawn()
            .expect("spinner");
        let mut activity = Activity::new(std::process::id());

        assert_eq!(activity.busy(0), None);

        std::thread::sleep(Duration::from_millis(250));
        let idle = activity.busy(0);

        std::thread::sleep(Duration::from_millis(600));
        let busy = activity.busy(0);

        let _ = child.kill();
        let _ = child.wait();

        assert_eq!(busy.map(|load| load.cpu), Some(true));
        assert_eq!(idle.map(|load| load.cpu), Some(false));
    }

    #[test]
    #[ignore = "started by a_busy_child_process_is_seen_and_a_sleeping_one_is_not"]
    fn spins_after_a_pause() {
        if std::env::var_os("NODAW_ACTIVITY_SPIN").is_none() {
            return;
        }

        std::thread::sleep(Duration::from_millis(400));

        let started = Instant::now();
        let mut value = 0u64;

        while started.elapsed() < Duration::from_secs(3) {
            value = std::hint::black_box(value.wrapping_mul(31).wrapping_add(7));
        }
    }
}

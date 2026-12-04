use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};

use super::stream::Mode;

const RESERVE_BYTES: u64 = 1536 << 20;

const HELPER_BYTES: u64 = 512 << 20;

const OFFLINE_WAIT: Duration = Duration::from_secs(60);

const LIVE_WAIT: Duration = Duration::from_secs(5);

const POLL: Duration = Duration::from_millis(50);

pub struct MemoryGate {
    starting: Mutex<u64>,
    reserve: u64,
    helper: u64,
    available: fn() -> Option<u64>,
}

impl Default for MemoryGate {
    fn default() -> Self {
        Self::new(RESERVE_BYTES, HELPER_BYTES, crate::memory::available_bytes)
    }
}

impl MemoryGate {
    pub fn new(reserve: u64, helper: u64, available: fn() -> Option<u64>) -> Self {
        Self {
            starting: Mutex::new(0),
            reserve,
            helper,
            available,
        }
    }

    pub fn admit(
        &self,
        plugin: &str,
        mode: Mode,
        shed: impl Fn() -> bool,
    ) -> Result<Starting<'_>, String> {
        let wait = match mode {
            Mode::Live => LIVE_WAIT,
            Mode::Offline => OFFLINE_WAIT,
        };

        self.admit_within(plugin, wait, shed)
    }

    fn admit_within(
        &self,
        plugin: &str,
        wait: Duration,
        shed: impl Fn() -> bool,
    ) -> Result<Starting<'_>, String> {
        let deadline = Instant::now() + wait;

        loop {
            let free = {
                let mut starting = self.starting.lock().expect("starting helpers");
                let free = (self.available)();
                let room = free.is_none_or(|free| {
                    free.saturating_sub((*starting + 1) * self.helper) >= self.reserve
                });

                if room {
                    *starting += 1;

                    return Ok(Starting { gate: self });
                }

                free.unwrap_or(0)
            };

            if shed() {
                continue;
            }

            if nodaw_dsp::offline::cancel_requested() || Instant::now() >= deadline {
                return Err(format!(
                    "not enough memory to start {plugin}: {} MiB free, {} MiB kept for the system",
                    free >> 20,
                    self.reserve >> 20
                ));
            }

            thread::sleep(POLL);
        }
    }
}

pub struct Starting<'a> {
    gate: &'a MemoryGate,
}

impl Drop for Starting<'_> {
    fn drop(&mut self) {
        *self.gate.starting.lock().expect("starting helpers") -= 1;
    }
}

#[cfg(test)]
mod tests {
    use std::cell::Cell;
    use std::time::Duration;

    use super::MemoryGate;

    const GIB: u64 = 1 << 30;

    #[test]
    fn helpers_still_loading_count_against_the_free_memory() {
        let gate = MemoryGate::new(GIB, GIB, || Some(3 * GIB));
        let first = gate.admit_within("a", Duration::ZERO, || false);
        let second = gate.admit_within("b", Duration::ZERO, || false);
        let third = gate.admit_within("c", Duration::ZERO, || false);

        assert!(first.is_ok() && second.is_ok());
        assert!(third.is_err_and(|reason| reason.contains("not enough memory to start c")));

        drop(second);

        assert!(gate.admit_within("c", Duration::ZERO, || false).is_ok());
    }

    #[test]
    fn idle_instances_go_before_a_start_gives_up() {
        let gate = MemoryGate::new(GIB, GIB, || Some(GIB / 2));
        let idle = Cell::new(2_u32);
        let shed = || {
            let left = idle.get();

            idle.set(left.saturating_sub(1));
            left > 0
        };

        assert!(gate.admit_within("a", Duration::ZERO, shed).is_err());
        assert_eq!(idle.get(), 0);
    }

    #[test]
    fn an_unknown_amount_of_memory_never_holds_a_start() {
        let gate = MemoryGate::new(GIB, GIB, || None);

        assert!(gate.admit_within("a", Duration::ZERO, || false).is_ok());
    }
}

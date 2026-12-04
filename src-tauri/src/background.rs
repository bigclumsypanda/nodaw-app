use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Condvar, Mutex, OnceLock};
use std::thread;
use std::time::Duration;

#[cfg(target_os = "linux")]
const BACKGROUND_NICE: i32 = 10;

const BACKGROUND_SLOTS: usize = 3;

const LANE_SLOTS: usize = 2;

const BUSY_PLAYBACK_PERMILLE: u32 = 700;
const BUSY_RECHECK: Duration = Duration::from_millis(250);

const LIVE_PREPARE_THREADS: usize = 2;

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Priority {
    Low,
    Normal,
    User,
}

#[derive(Default)]
struct Slots {
    running: [usize; 2],
    waiting: [usize; 2],
}

static SLOTS: Mutex<Slots> = Mutex::new(Slots {
    running: [0; 2],
    waiting: [0; 2],
});
static FREED: Condvar = Condvar::new();
static PLAYBACK_LOAD: AtomicU32 = AtomicU32::new(0);

pub fn init_render_pool() {
    let _ = rayon::ThreadPoolBuilder::new()
        .num_threads(render_threads(
            thread::available_parallelism().map_or(2, |count| count.get()),
        ))
        .thread_name(|index| format!("nodaw-render-{index}"))
        .start_handler(|_| lower_current_thread())
        .build_global();
}

fn render_threads(cores: usize) -> usize {
    let reserved = if cores <= 4 { 2 } else { 1 };

    cores.saturating_sub(reserved).max(1)
}

pub fn set_playback_load(p99_permille: u32) {
    PLAYBACK_LOAD.store(p99_permille, Ordering::Relaxed);
}

pub fn run<T: Send>(priority: Priority, work: impl FnOnce() -> T + Send) -> T {
    let _turn = Turn::take(priority);

    in_turn(work)
}

pub fn run_cancellable<T: Send>(
    priority: Priority,
    cancel: &AtomicBool,
    work: impl FnOnce() -> T + Send,
) -> Option<T> {
    let _turn = Turn::take_until(priority, Some(cancel))?;

    Some(in_turn(work))
}

pub fn wake_waiting() {
    FREED.notify_all();
}

fn in_turn<T: Send>(work: impl FnOnce() -> T + Send) -> T {
    let progress = nodaw_dsp::offline_progress::InheritedProgress::current();

    thread::scope(|scope| {
        thread::Builder::new()
            .name("nodaw-offline".into())
            .spawn_scoped(scope, || {
                let _progress = progress.enter();

                lower_current_thread();
                work()
            })
            .expect("offline render thread")
            .join()
            .unwrap_or_else(|panic| std::panic::resume_unwind(panic))
    })
}

pub fn yield_slot(priority: Priority) {
    yield_slot_until(priority, None);
}

pub fn yield_slot_until(priority: Priority, cancel: Option<&AtomicBool>) {
    if priority == Priority::User {
        return;
    }

    {
        let mut slots = SLOTS
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());

        let lane = lane(priority);

        slots.running[lane] = slots.running[lane].saturating_sub(1);
    }

    FREED.notify_all();

    match Turn::take_until(priority, cancel) {
        Some(turn) => std::mem::forget(turn),
        None => Turn::force(priority),
    }
}

pub fn prepare_live<T: Send>(work: impl FnOnce() -> T + Send) -> T {
    static POOL: OnceLock<Option<rayon::ThreadPool>> = OnceLock::new();

    let pool = POOL.get_or_init(|| {
        rayon::ThreadPoolBuilder::new()
            .num_threads(LIVE_PREPARE_THREADS)
            .thread_name(|index| format!("nodaw-prepare-{index}"))
            .build()
            .ok()
    });

    match pool {
        Some(pool) => pool.install(work),
        None => work(),
    }
}

struct Turn {
    lane: Option<usize>,
}

fn lane(priority: Priority) -> usize {
    usize::from(priority != Priority::Low)
}

impl Turn {
    fn take(priority: Priority) -> Self {
        Self::take_until(priority, None).expect("a turn without a cancel flag always comes")
    }

    fn take_until(priority: Priority, cancel: Option<&AtomicBool>) -> Option<Self> {
        if priority == Priority::User {
            return Some(Self { lane: None });
        }

        let lane = lane(priority);
        let mut slots = SLOTS
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());

        slots.waiting[lane] += 1;

        loop {
            let normal_waits = priority == Priority::Low && slots.waiting[1] > 0;
            let busy = priority == Priority::Low
                && PLAYBACK_LOAD.load(Ordering::Relaxed) > BUSY_PLAYBACK_PERMILLE;

            let total: usize = slots.running.iter().sum();

            if total < BACKGROUND_SLOTS
                && slots.running[lane] < LANE_SLOTS
                && !normal_waits
                && !busy
            {
                break;
            }

            if cancel.is_some_and(|cancel| cancel.load(Ordering::Acquire)) {
                slots.waiting[lane] -= 1;

                return None;
            }

            slots = FREED
                .wait_timeout(slots, BUSY_RECHECK)
                .unwrap_or_else(|poisoned| poisoned.into_inner())
                .0;
        }

        slots.waiting[lane] -= 1;
        slots.running[lane] += 1;

        Some(Self { lane: Some(lane) })
    }

    fn force(priority: Priority) {
        SLOTS
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .running[lane(priority)] += 1;
    }
}

impl Drop for Turn {
    fn drop(&mut self) {
        let Some(lane) = self.lane else {
            return;
        };

        let mut slots = SLOTS
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());

        slots.running[lane] -= 1;
        drop(slots);
        FREED.notify_all();
    }
}

#[cfg(target_os = "linux")]
pub(crate) fn lower_current_thread() {
    // SAFETY: on Linux `setpriority(PRIO_PROCESS, tid)` changes only the
    // calling thread; lowering priority needs no privilege.
    unsafe {
        let tid = libc::syscall(libc::SYS_gettid) as libc::id_t;

        libc::setpriority(libc::PRIO_PROCESS, tid, BACKGROUND_NICE);
    }
}

#[cfg(not(target_os = "linux"))]
pub(crate) fn lower_current_thread() {}

#[cfg(test)]
mod tests {
    use std::sync::atomic::AtomicUsize;
    use std::sync::Arc;

    use super::*;

    #[test]
    fn leaves_cores_to_playback_and_caps_background_jobs() {
        assert_eq!(render_threads(2), 1);
        assert_eq!(render_threads(4), 2);
        assert_eq!(render_threads(16), 15);

        let running = Arc::new(AtomicUsize::new(0));
        let most = Arc::new(AtomicUsize::new(0));
        let jobs: Vec<_> = (0..6)
            .map(|_| {
                let (running, most) = (Arc::clone(&running), Arc::clone(&most));

                thread::spawn(move || {
                    run(Priority::Normal, || {
                        let now = running.fetch_add(1, Ordering::SeqCst) + 1;

                        most.fetch_max(now, Ordering::SeqCst);
                        thread::sleep(Duration::from_millis(20));
                        running.fetch_sub(1, Ordering::SeqCst);
                    })
                })
            })
            .collect();

        for job in jobs {
            job.join().expect("job");
        }

        assert!(most.load(Ordering::SeqCst) <= LANE_SLOTS);
        assert_eq!(run(Priority::User, || 7), 7, "user work runs at once");
    }

    #[test]
    fn two_low_jobs_leave_a_slot_for_normal_work() {
        let (started, low_running) = std::sync::mpsc::channel();
        let (release, held) = std::sync::mpsc::channel::<()>();
        let held = Arc::new(std::sync::Mutex::new(held));
        let low: Vec<_> = (0..2)
            .map(|_| {
                let (started, held) = (started.clone(), Arc::clone(&held));

                thread::spawn(move || {
                    run(Priority::Low, || {
                        started.send(()).expect("started");
                        let _ = held.lock().expect("held").recv();
                    })
                })
            })
            .collect();

        for _ in 0..2 {
            low_running
                .recv_timeout(Duration::from_secs(2))
                .expect("both low jobs run");
        }

        let normal = thread::spawn(|| run(Priority::Normal, || 5));

        assert_eq!(
            normal.join().expect("normal"),
            5,
            "a slot stays free for normal work"
        );

        for _ in 0..2 {
            release.send(()).expect("release");
        }

        for job in low {
            job.join().expect("low");
        }
    }

    #[test]
    fn a_running_low_job_waits_at_its_next_job_while_playback_is_busy() {
        let (sender, receiver) = std::sync::mpsc::channel();

        set_playback_load(BUSY_PLAYBACK_PERMILLE + 100);

        let job = thread::spawn(move || {
            run(Priority::Normal, || ());
            SLOTS.lock().expect("slots").running[0] += 1;
            yield_slot(Priority::Low);
            sender.send(()).expect("send");
            SLOTS.lock().expect("slots").running[0] -= 1;
        });

        assert!(
            receiver.recv_timeout(Duration::from_millis(400)).is_err(),
            "held while busy"
        );
        set_playback_load(0);
        assert!(
            receiver.recv_timeout(Duration::from_secs(2)).is_ok(),
            "resumes once playback is calm"
        );
        job.join().expect("job");
    }

    #[test]
    fn a_low_job_cancelled_while_it_waits_for_its_turn_never_runs() {
        set_playback_load(BUSY_PLAYBACK_PERMILLE + 100);

        let cancel = Arc::new(AtomicBool::new(false));
        let flag = Arc::clone(&cancel);
        let job = thread::spawn(move || run_cancellable(Priority::Low, &flag, || 1));

        thread::sleep(Duration::from_millis(100));
        cancel.store(true, Ordering::Release);
        wake_waiting();

        assert_eq!(
            job.join().expect("job"),
            None,
            "canceled behind busy playback"
        );
        assert_eq!(
            SLOTS.lock().expect("slots").waiting[0],
            0,
            "it left the queue"
        );
        set_playback_load(0);
        assert_eq!(
            run_cancellable(Priority::Low, &AtomicBool::new(false), || 2),
            Some(2)
        );
    }
}

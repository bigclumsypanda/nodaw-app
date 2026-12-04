use std::cell::Cell;
use std::marker::PhantomData;
use std::sync::atomic::{AtomicU64, Ordering};

#[derive(Debug, Default)]
pub struct RenderProgress {
    done: AtomicU64,
    total: AtomicU64,
    passes: AtomicU64,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct ProgressReading {
    pub pass: u64,
    pub done: u64,
    pub total: u64,
}

impl RenderProgress {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn reading(&self) -> ProgressReading {
        ProgressReading {
            pass: self.passes.load(Ordering::Relaxed),
            done: self.done.load(Ordering::Relaxed),
            total: self.total.load(Ordering::Relaxed),
        }
    }

    fn start(&self, total: u64) {
        self.done.store(0, Ordering::Relaxed);
        self.total.store(total, Ordering::Relaxed);
        self.passes.fetch_add(1, Ordering::Relaxed);
    }

    fn advance(&self, done: u64) {
        let total = self.total.load(Ordering::Relaxed);

        self.done.store(done.min(total), Ordering::Relaxed);
    }
}

thread_local! {
    static PROGRESS: Cell<*const RenderProgress> = const { Cell::new(std::ptr::null()) };
}

pub struct ProgressScope<'a> {
    previous: *const RenderProgress,
    _progress: PhantomData<&'a RenderProgress>,
}

pub fn progress_scope(progress: &RenderProgress) -> ProgressScope<'_> {
    let previous = PROGRESS.with(|current| current.replace(progress));

    ProgressScope {
        previous,
        _progress: PhantomData,
    }
}

impl Drop for ProgressScope<'_> {
    fn drop(&mut self) {
        PROGRESS.with(|current| current.set(self.previous));
    }
}

#[derive(Clone, Copy)]
pub struct InheritedProgress(*const RenderProgress);

// SAFETY: the pointer is the progress a `ProgressScope` on the starting
// thread borrows; the runner joins the thread it hands it to before that
// scope ends, so the progress outlives every use.
unsafe impl Send for InheritedProgress {}
unsafe impl Sync for InheritedProgress {}

impl InheritedProgress {
    pub fn current() -> Self {
        Self(PROGRESS.with(Cell::get))
    }

    pub fn enter(&self) -> ProgressScope<'_> {
        ProgressScope {
            previous: PROGRESS.with(|current| current.replace(self.0)),
            _progress: PhantomData,
        }
    }
}

fn with_current(report: impl FnOnce(&RenderProgress)) {
    PROGRESS.with(|current| {
        let progress = current.get();

        // SAFETY: a non-null pointer is the one a live `ProgressScope` on this
        // thread borrows; the scope restores the previous value before the
        // borrow ends.
        if let Some(progress) = unsafe { progress.as_ref() } {
            report(progress);
        }
    });
}

pub(crate) fn report_start(total: u64) {
    with_current(|progress| progress.start(total));
}

pub(crate) fn report_frames(done: u64) {
    with_current(|progress| progress.advance(done));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reports_reach_the_scope_on_this_thread_only_while_it_lasts() {
        let progress = RenderProgress::new();

        report_start(100);
        assert_eq!(progress.reading(), ProgressReading::default());

        {
            let _scope = progress_scope(&progress);

            report_start(100);
            report_frames(40);
            assert_eq!(
                progress.reading(),
                ProgressReading {
                    pass: 1,
                    done: 40,
                    total: 100
                }
            );

            report_frames(140);
            report_start(50);
            report_frames(10);
        }

        report_frames(50);
        assert_eq!(
            progress.reading(),
            ProgressReading {
                pass: 2,
                done: 10,
                total: 50
            }
        );
    }
}

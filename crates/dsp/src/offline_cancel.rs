use std::cell::Cell;
use std::marker::PhantomData;
use std::sync::atomic::{AtomicBool, Ordering};

thread_local! {
    static CANCEL: Cell<*const AtomicBool> = const { Cell::new(std::ptr::null()) };
}

pub struct CancelScope<'a> {
    previous: *const AtomicBool,
    _flag: PhantomData<&'a AtomicBool>,
}

pub fn cancel_scope(cancel: &AtomicBool) -> CancelScope<'_> {
    let previous = CANCEL.with(|current| current.replace(cancel));

    CancelScope {
        previous,
        _flag: PhantomData,
    }
}

impl Drop for CancelScope<'_> {
    fn drop(&mut self) {
        CANCEL.with(|current| current.set(self.previous));
    }
}

pub fn cancel_requested() -> bool {
    CANCEL.with(|current| {
        let flag = current.get();

        // SAFETY: a non-null flag is the one a live `CancelScope` on this
        // thread borrows; the scope restores the previous value before the
        // borrow ends.
        !flag.is_null() && unsafe { (*flag).load(Ordering::Relaxed) }
    })
}

#[cfg(not(target_arch = "wasm32"))]
#[derive(Clone, Copy)]
pub(crate) struct InheritedCancel(*const AtomicBool);

// SAFETY: the pointer is the flag a `CancelScope` on the render thread
// borrows; the worker jobs it reaches are joined (`rayon::scope`) before that
// thread leaves the block, so the flag outlives every use.
#[cfg(not(target_arch = "wasm32"))]
unsafe impl Send for InheritedCancel {}
#[cfg(not(target_arch = "wasm32"))]
unsafe impl Sync for InheritedCancel {}

#[cfg(not(target_arch = "wasm32"))]
impl InheritedCancel {
    pub(crate) fn current() -> Self {
        Self(CANCEL.with(Cell::get))
    }

    pub(crate) fn enter(&self) -> CancelScope<'_> {
        CancelScope {
            previous: CANCEL.with(|current| current.replace(self.0)),
            _flag: PhantomData,
        }
    }
}

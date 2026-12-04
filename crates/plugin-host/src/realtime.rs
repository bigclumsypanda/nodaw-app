use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;
use std::sync::atomic::{AtomicU64, Ordering};

thread_local! {
    static AUDIO_THREAD: Cell<bool> = const { Cell::new(false) };
    static COUNTING: Cell<bool> = const { Cell::new(false) };
}

static AUDIO_ALLOCATIONS: AtomicU64 = AtomicU64::new(0);

pub fn is_audio_thread() -> bool {
    AUDIO_THREAD.try_with(Cell::get).unwrap_or(false)
}

pub fn enter_audio_thread() {
    AUDIO_THREAD.with(|flag| flag.set(true));

    #[cfg(windows)]
    boost_windows_thread();
}

#[cfg(windows)]
fn boost_windows_thread() {
    use windows_sys::Win32::System::Threading::{
        AvSetMmThreadCharacteristicsW, GetCurrentThread, SetThreadPriority,
        THREAD_PRIORITY_TIME_CRITICAL,
    };

    let task: Vec<u16> = "Pro Audio\0".encode_utf16().collect();
    let mut index = 0u32;

    // SAFETY: a NUL-terminated task name and a valid out pointer; the
    // pseudo-handle of the current thread needs no closing.
    unsafe {
        if AvSetMmThreadCharacteristicsW(task.as_ptr(), &mut index).is_null() {
            SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_TIME_CRITICAL);
        }
    }
}

pub fn thread_id() -> i32 {
    #[cfg(target_os = "linux")]
    {
        rustix::thread::gettid().as_raw_nonzero().get()
    }

    #[cfg(not(target_os = "linux"))]
    {
        0
    }
}

pub fn audio_allocations() -> u64 {
    AUDIO_ALLOCATIONS.load(Ordering::Relaxed)
}

pub struct HostCode {
    previous: Option<bool>,
}

impl HostCode {
    pub fn enter() -> Self {
        Self::switch(true)
    }

    pub fn plugin() -> Self {
        Self::switch(false)
    }

    fn switch(counting: bool) -> Self {
        let previous = is_audio_thread().then(|| COUNTING.with(|flag| flag.replace(counting)));

        Self { previous }
    }
}

impl Drop for HostCode {
    fn drop(&mut self) {
        if let Some(previous) = self.previous {
            COUNTING.with(|flag| flag.set(previous));
        }
    }
}

fn note_allocation() {
    if COUNTING.try_with(Cell::get).unwrap_or(false) {
        AUDIO_ALLOCATIONS.fetch_add(1, Ordering::Relaxed);
    }
}

pub struct CountingAllocator;

// SAFETY: every call forwards to `System` with the same arguments.
unsafe impl GlobalAlloc for CountingAllocator {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        note_allocation();
        System.alloc(layout)
    }

    unsafe fn alloc_zeroed(&self, layout: Layout) -> *mut u8 {
        note_allocation();
        System.alloc_zeroed(layout)
    }

    unsafe fn realloc(&self, ptr: *mut u8, layout: Layout, new_size: usize) -> *mut u8 {
        note_allocation();
        System.realloc(ptr, layout, new_size)
    }

    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        note_allocation();
        System.dealloc(ptr, layout)
    }
}

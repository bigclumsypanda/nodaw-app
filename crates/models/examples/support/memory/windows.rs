// Checked on Windows only.

use windows_sys::Win32::System::ProcessStatus::{GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS};
use windows_sys::Win32::System::Threading::GetCurrentProcess;

pub fn peak() -> String {
    counters().map_or_else(
        || "unknown".into(),
        |counters| kilobytes(counters.PeakWorkingSetSize),
    )
}

pub fn current() -> String {
    counters().map_or_else(
        || "unknown".into(),
        |counters| kilobytes(counters.WorkingSetSize),
    )
}

fn counters() -> Option<PROCESS_MEMORY_COUNTERS> {
    let size = std::mem::size_of::<PROCESS_MEMORY_COUNTERS>() as u32;
    // SAFETY: an all-zero PROCESS_MEMORY_COUNTERS is valid; the call fills at most `size` bytes of it.
    let mut counters: PROCESS_MEMORY_COUNTERS = unsafe { std::mem::zeroed() };

    counters.cb = size;

    // SAFETY: the current-process pseudo handle needs no closing and `counters` outlives the call.
    let ok = unsafe { GetProcessMemoryInfo(GetCurrentProcess(), &mut counters, size) };

    (ok != 0).then_some(counters)
}

fn kilobytes(bytes: usize) -> String {
    format!("{} kB", bytes / 1024)
}

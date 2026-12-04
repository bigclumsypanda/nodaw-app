use std::time::Duration;

pub fn tree_usage(pid: u32) -> Option<(Duration, u64)> {
    use windows_sys::Win32::Foundation::{CloseHandle, FILETIME};
    use windows_sys::Win32::System::Threading::{
        GetProcessIoCounters, GetProcessTimes, OpenProcess, IO_COUNTERS,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };

    let tree = tree(pid);
    let ticks =
        |time: FILETIME| (u64::from(time.dwHighDateTime) << 32) | u64::from(time.dwLowDateTime);
    let mut cpu = 0u64;
    let mut read = 0u64;
    let mut found = false;

    for process in tree {
        // SAFETY: plain queries on a handle closed before the next one opens.
        unsafe {
            let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, process);

            if handle.is_null() {
                continue;
            }

            let zero = FILETIME {
                dwLowDateTime: 0,
                dwHighDateTime: 0,
            };
            let (mut created, mut exited, mut kernel, mut user) = (zero, zero, zero, zero);
            let mut io: IO_COUNTERS = std::mem::zeroed();

            if GetProcessTimes(handle, &mut created, &mut exited, &mut kernel, &mut user) != 0 {
                found = true;
                cpu += ticks(kernel) + ticks(user);

                if GetProcessIoCounters(handle, &mut io) != 0 {
                    read += io.ReadTransferCount;
                }
            }

            CloseHandle(handle);
        }
    }

    found.then(|| (Duration::from_nanos(cpu * 100), read))
}

pub fn app_cpu_time() -> Option<Duration> {
    use windows_sys::Win32::Foundation::FILETIME;
    use windows_sys::Win32::System::Threading::{GetCurrentProcess, GetProcessTimes};

    let ticks =
        |time: FILETIME| (u64::from(time.dwHighDateTime) << 32) | u64::from(time.dwLowDateTime);
    let zero = FILETIME {
        dwLowDateTime: 0,
        dwHighDateTime: 0,
    };
    let (mut created, mut exited, mut kernel, mut user) = (zero, zero, zero, zero);
    // SAFETY: the pseudo handle of this process needs no closing.
    let own = unsafe {
        GetProcessTimes(
            GetCurrentProcess(),
            &mut created,
            &mut exited,
            &mut kernel,
            &mut user,
        )
    } != 0;

    if !own {
        return None;
    }

    let own = Duration::from_nanos((ticks(kernel) + ticks(user)) * 100);

    match nodaw_plugin_ipc::process::helpers_cpu_time() {
        Some(helpers) => Some(own + helpers),
        None => tree_usage(std::process::id()).map(|(cpu, _)| cpu),
    }
}

// Not yet checked on Windows.
pub fn tree_memory(pid: u32) -> Option<u64> {
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::ProcessStatus::{
        K32GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS,
    };
    use windows_sys::Win32::System::Threading::{OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};

    let mut total = 0u64;
    let mut found = false;

    for process in tree(pid) {
        // SAFETY: a plain query on a handle closed before the next one opens.
        unsafe {
            let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, process);

            if handle.is_null() {
                continue;
            }

            let mut counters: PROCESS_MEMORY_COUNTERS = std::mem::zeroed();
            let size = std::mem::size_of::<PROCESS_MEMORY_COUNTERS>() as u32;

            if K32GetProcessMemoryInfo(handle, &mut counters, size) != 0 {
                found = true;
                total += counters.WorkingSetSize as u64;
            }

            CloseHandle(handle);
        }
    }

    found.then_some(total)
}

fn tree(pid: u32) -> Vec<u32> {
    use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
        TH32CS_SNAPPROCESS,
    };

    let mut parents = Vec::new();

    // SAFETY: a process snapshot walked with a correctly sized entry and closed after.
    unsafe {
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);

        if snapshot != INVALID_HANDLE_VALUE {
            let mut entry: PROCESSENTRY32W = std::mem::zeroed();

            entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;

            if Process32FirstW(snapshot, &mut entry) != 0 {
                loop {
                    parents.push((entry.th32ProcessID, entry.th32ParentProcessID));

                    if Process32NextW(snapshot, &mut entry) == 0 {
                        break;
                    }
                }
            }

            CloseHandle(snapshot);
        }
    }

    let mut tree = vec![pid];
    let mut index = 0;

    while index < tree.len() && tree.len() < 256 {
        let parent = tree[index];

        tree.extend(
            parents
                .iter()
                .filter(|(child, of)| *of == parent && *child != parent)
                .map(|(child, _)| *child),
        );
        index += 1;
    }

    tree
}

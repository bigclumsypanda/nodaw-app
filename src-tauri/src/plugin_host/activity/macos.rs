use std::time::Duration;

// Reads count disk I/O only (macOS has no page-cache read counter), so a cached library load shows as CPU. Checked on macOS arm64.
pub fn tree_usage(pid: u32) -> Option<(Duration, u64)> {
    let mut ticks = 0u64;
    let mut read = 0u64;
    let mut found = false;

    for info in tree(pid)?.into_iter().filter_map(rusage) {
        found = true;
        ticks += info.ri_user_time + info.ri_system_time;
        read += info.ri_diskio_bytesread;
    }

    found.then(|| (mach_duration(ticks), read))
}

pub fn app_cpu_time() -> Option<Duration> {
    let (running, _) = tree_usage(std::process::id())?;
    // SAFETY: getrusage fills the zeroed struct it is given.
    let children = unsafe {
        let mut usage: libc::rusage = std::mem::zeroed();

        (libc::getrusage(libc::RUSAGE_CHILDREN, &mut usage) == 0).then_some(usage)
    }?;
    let time = |value: libc::timeval| {
        Duration::from_secs(value.tv_sec.max(0) as u64)
            + Duration::from_micros(value.tv_usec.max(0) as u64)
    };

    Some(running + time(children.ru_utime) + time(children.ru_stime))
}

pub fn tree_memory(pid: u32) -> Option<u64> {
    let footprints: Vec<u64> = tree(pid)?
        .into_iter()
        .filter_map(rusage)
        .map(|info| info.ri_phys_footprint)
        .collect();

    (!footprints.is_empty()).then(|| footprints.iter().sum())
}

fn tree(pid: u32) -> Option<Vec<libc::pid_t>> {
    let mut tree = vec![libc::pid_t::try_from(pid).ok()?];
    let mut index = 0;

    while index < tree.len() && tree.len() < 256 {
        tree.extend(children(tree[index]));
        index += 1;
    }

    Some(tree)
}

fn rusage(process: libc::pid_t) -> Option<libc::rusage_info_v2> {
    let mut info = std::mem::MaybeUninit::<libc::rusage_info_v2>::zeroed();
    // SAFETY: `info` is a buffer of the size the V2 flavour writes.
    let status = unsafe {
        libc::proc_pid_rusage(
            process,
            libc::RUSAGE_INFO_V2,
            info.as_mut_ptr().cast::<libc::rusage_info_t>(),
        )
    };

    // SAFETY: a zero status filled the whole structure.
    (status == 0).then(|| unsafe { info.assume_init() })
}

fn children(pid: libc::pid_t) -> Vec<libc::pid_t> {
    let mut pids = vec![0 as libc::pid_t; 64];
    let size = (pids.len() * std::mem::size_of::<libc::pid_t>()) as libc::c_int;
    // SAFETY: the buffer holds `size` bytes of pids.
    let count = unsafe { libc::proc_listchildpids(pid, pids.as_mut_ptr().cast(), size) };

    pids.truncate(usize::try_from(count).unwrap_or(0).min(pids.len()));
    pids.retain(|child| *child > 0);
    pids
}

// `proc_pid_rusage` times are Mach absolute time units (ns on Intel, 125/3 ns on Apple silicon).
fn mach_duration(ticks: u64) -> Duration {
    let mut timebase = mach2::mach_time::mach_timebase_info { numer: 0, denom: 0 };
    // SAFETY: fills the two fields of `timebase`.
    let status = unsafe { mach2::mach_time::mach_timebase_info(&mut timebase) };

    if status != 0 || timebase.denom == 0 {
        return Duration::from_nanos(ticks);
    }

    Duration::from_nanos(
        (u128::from(ticks) * u128::from(timebase.numer) / u128::from(timebase.denom)) as u64,
    )
}

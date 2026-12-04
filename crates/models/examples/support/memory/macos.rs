pub fn peak() -> String {
    // SAFETY: an all-zero rusage is valid; the call fills it.
    let mut usage: libc::rusage = unsafe { std::mem::zeroed() };
    // SAFETY: `usage` outlives the call.
    let ok = unsafe { libc::getrusage(libc::RUSAGE_SELF, &mut usage) } == 0;

    if ok {
        kilobytes(usage.ru_maxrss as u64)
    } else {
        "unknown".into()
    }
}

pub fn current() -> String {
    let size = std::mem::size_of::<libc::proc_taskinfo>() as libc::c_int;
    // SAFETY: an all-zero proc_taskinfo is valid; the call fills at most `size` bytes of it.
    let mut info: libc::proc_taskinfo = unsafe { std::mem::zeroed() };
    // SAFETY: `info` outlives the call and is `size` bytes long.
    let written = unsafe {
        libc::proc_pidinfo(
            libc::getpid(),
            libc::PROC_PIDTASKINFO,
            0,
            std::ptr::addr_of_mut!(info).cast(),
            size,
        )
    };

    if written == size {
        kilobytes(info.pti_resident_size)
    } else {
        "unknown".into()
    }
}

fn kilobytes(bytes: u64) -> String {
    format!("{} kB", bytes / 1024)
}

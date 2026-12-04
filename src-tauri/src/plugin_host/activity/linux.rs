use std::time::Duration;

pub fn tree_usage(pid: u32) -> Option<(Duration, u64)> {
    let ticks = clock_ticks();
    let mut cpu = 0u64;
    let mut read = 0u64;
    let mut found = false;

    for process in tree(pid, |_| true)? {
        if let Some((_, used)) = stat(process) {
            found = true;
            cpu += used;
            read += read_bytes(process).unwrap_or(0);
        }
    }

    found.then(|| (Duration::from_secs_f64(cpu as f64 / ticks), read))
}

// Not yet checked on Linux.
pub fn app_cpu_time() -> Option<Duration> {
    let (running, _) = tree_usage(std::process::id())?;
    let text = std::fs::read_to_string("/proc/self/stat").ok()?;
    let fields: Vec<&str> = text.get(text.rfind(')')? + 2..)?.split(' ').collect();
    let reaped: u64 = fields.get(13)?.parse::<u64>().ok()? + fields.get(14)?.parse::<u64>().ok()?;

    Some(running + Duration::from_secs_f64(reaped as f64 / clock_ticks()))
}

pub fn tree_memory(pid: u32) -> Option<u64> {
    let sizes: Vec<u64> = tree(pid, |child| !webkit(child))?
        .into_iter()
        .filter_map(resident_bytes)
        .collect();

    (!sizes.is_empty()).then(|| sizes.iter().sum())
}

fn tree(pid: u32, keep: impl Fn(u32) -> bool) -> Option<Vec<u32>> {
    let mut parents = Vec::new();

    for entry in std::fs::read_dir("/proc").ok()?.flatten() {
        let Some(child) = entry
            .file_name()
            .to_str()
            .and_then(|name| name.parse::<u32>().ok())
        else {
            continue;
        };

        if let Some((parent, _)) = stat(child) {
            parents.push((child, parent));
        }
    }

    let mut tree = vec![pid];
    let mut index = 0;

    while index < tree.len() && tree.len() < 256 {
        let parent = tree[index];

        tree.extend(
            parents
                .iter()
                .filter(|(child, of)| *of == parent && keep(*child))
                .map(|(child, _)| *child),
        );
        index += 1;
    }

    Some(tree)
}

fn webkit(pid: u32) -> bool {
    let named = std::fs::read_to_string(format!("/proc/{pid}/comm"))
        .is_ok_and(|name| name.starts_with("WebKit"));

    named
        || std::fs::read(format!("/proc/{pid}/cmdline")).is_ok_and(|line| {
            line.split(|byte| *byte == 0).any(|argument| {
                argument.ends_with(b"/WebKitWebProcess")
                    || argument.ends_with(b"/WebKitNetworkProcess")
                    || argument.ends_with(b"/WebKitGPUProcess")
            })
        })
}

fn resident_bytes(pid: u32) -> Option<u64> {
    let pss = std::fs::read_to_string(format!("/proc/{pid}/smaps_rollup"))
        .ok()
        .and_then(|text| {
            text.lines()
                .find_map(|line| line.strip_prefix("Pss:"))
                .and_then(|value| {
                    value
                        .trim()
                        .trim_end_matches("kB")
                        .trim()
                        .parse::<u64>()
                        .ok()
                })
        });

    if let Some(kib) = pss {
        return Some(kib * 1024);
    }

    let statm = std::fs::read_to_string(format!("/proc/{pid}/statm")).ok()?;
    let pages: u64 = statm.split_whitespace().nth(1)?.parse().ok()?;
    // SAFETY: `sysconf` reads a constant of the running system.
    let page = unsafe { libc::sysconf(libc::_SC_PAGESIZE) };

    Some(pages * u64::try_from(page).unwrap_or(4096))
}

fn stat(pid: u32) -> Option<(u32, u64)> {
    let text = std::fs::read_to_string(format!("/proc/{pid}/stat")).ok()?;
    // The name may contain spaces and parentheses: fields follow the last `)`.
    let fields: Vec<&str> = text.get(text.rfind(')')? + 2..)?.split(' ').collect();
    let parent = fields.get(1)?.parse().ok()?;
    let user: u64 = fields.get(11)?.parse().ok()?;
    let system: u64 = fields.get(12)?.parse().ok()?;

    Some((parent, user + system))
}

fn read_bytes(pid: u32) -> Option<u64> {
    let text = std::fs::read_to_string(format!("/proc/{pid}/io")).ok()?;
    let field = |name: &str| -> u64 {
        text.lines()
            .find_map(|line| line.strip_prefix(name))
            .and_then(|value| value.trim().parse().ok())
            .unwrap_or(0)
    };

    Some(field("rchar:") + field("read_bytes:"))
}

fn clock_ticks() -> f64 {
    // SAFETY: `sysconf` reads a constant of the running system.
    let ticks = unsafe { libc::sysconf(libc::_SC_CLK_TCK) };

    if ticks > 0 {
        ticks as f64
    } else {
        100.0
    }
}

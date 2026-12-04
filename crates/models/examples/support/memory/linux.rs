pub fn peak() -> String {
    status_line("VmHWM")
}

pub fn current() -> String {
    status_line("VmRSS")
}

fn status_line(key: &str) -> String {
    std::fs::read_to_string("/proc/self/status")
        .ok()
        .and_then(|status| {
            status
                .lines()
                .find(|line| line.starts_with(key))
                .map(|line| line[key.len() + 1..].trim().to_string())
        })
        .unwrap_or_else(|| "unknown".into())
}

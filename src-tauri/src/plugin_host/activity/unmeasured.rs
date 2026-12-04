use std::time::Duration;

pub fn tree_usage(_pid: u32) -> Option<(Duration, u64)> {
    None
}

pub fn app_cpu_time() -> Option<Duration> {
    None
}

pub fn tree_memory(_pid: u32) -> Option<u64> {
    None
}

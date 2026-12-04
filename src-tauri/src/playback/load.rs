use std::collections::VecDeque;
use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

const BUCKETS: usize = 100;
const BUCKET_PERMILLE: u32 = 20;
const WINDOW: Duration = Duration::from_secs(3);

#[derive(Clone, Copy, Debug, Default, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadStats {
    pub average: f32,
    pub p99: f32,
    pub peak: f32,
}

struct Tick {
    at: Instant,
    buckets: [u32; BUCKETS],
    peak: u32,
    sum: u64,
    count: u64,
}

pub struct LoadMeter {
    buckets: [AtomicU32; BUCKETS],
    peak: AtomicU32,
    sum: AtomicU64,
    count: AtomicU64,
    window: Mutex<VecDeque<Tick>>,
}

impl Default for LoadMeter {
    fn default() -> Self {
        Self::new()
    }
}

impl LoadMeter {
    pub fn new() -> Self {
        Self {
            buckets: [const { AtomicU32::new(0) }; BUCKETS],
            peak: AtomicU32::new(0),
            sum: AtomicU64::new(0),
            count: AtomicU64::new(0),
            window: Mutex::new(VecDeque::new()),
        }
    }

    pub fn record(&self, micros: u64, budget_micros: u64) {
        let permille =
            (micros.saturating_mul(1_000) / budget_micros.max(1)).min(u32::MAX as u64) as u32;
        let bucket = ((permille / BUCKET_PERMILLE) as usize).min(BUCKETS - 1);

        self.buckets[bucket].fetch_add(1, Ordering::Relaxed);
        self.peak.fetch_max(permille, Ordering::Relaxed);
        self.sum.fetch_add(permille as u64, Ordering::Relaxed);
        self.count.fetch_add(1, Ordering::Relaxed);
    }

    pub fn read(&self) -> LoadStats {
        self.read_at(Instant::now())
    }

    fn read_at(&self, now: Instant) -> LoadStats {
        let tick = Tick {
            at: now,
            buckets: std::array::from_fn(|index| self.buckets[index].swap(0, Ordering::Relaxed)),
            peak: self.peak.swap(0, Ordering::Relaxed),
            sum: self.sum.swap(0, Ordering::Relaxed),
            count: self.count.swap(0, Ordering::Relaxed),
        };
        let mut window = self
            .window
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());

        window.push_back(tick);

        while window
            .front()
            .is_some_and(|oldest| now.duration_since(oldest.at) > WINDOW)
        {
            window.pop_front();
        }

        LoadMeter::stats(&window)
    }

    fn stats(window: &VecDeque<Tick>) -> LoadStats {
        let count: u64 = window.iter().map(|tick| tick.count).sum();

        if count == 0 {
            return LoadStats::default();
        }

        let sum: u64 = window.iter().map(|tick| tick.sum).sum();
        let peak = window.iter().map(|tick| tick.peak).max().unwrap_or(0);
        let target = (count * 99).div_ceil(100);
        let mut seen = 0_u64;
        let mut p99 = 0_u32;

        for bucket in 0..BUCKETS {
            seen += window
                .iter()
                .map(|tick| tick.buckets[bucket] as u64)
                .sum::<u64>();

            if seen >= target {
                p99 = (bucket as u32 + 1) * BUCKET_PERMILLE;
                break;
            }
        }

        LoadStats {
            average: sum as f32 / count as f32 / 10.0,
            p99: p99.min(peak.max(BUCKET_PERMILLE)) as f32 / 10.0,
            peak: peak as f32 / 10.0,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_average_percentile_and_peak_over_a_sliding_window() {
        let meter = LoadMeter::new();
        let start = Instant::now();

        for _ in 0..990 {
            meter.record(1_000, 5_000);
        }

        for _ in 0..10 {
            meter.record(4_500, 5_000);
        }

        let stats = meter.read_at(start);

        assert!((stats.average - 20.7).abs() < 0.1, "{stats:?}");
        assert!((stats.p99 - 22.0).abs() < 0.1, "{stats:?}");
        assert!((stats.peak - 90.0).abs() < 0.1, "{stats:?}");

        meter.record(500, 5_000);

        let later = meter.read_at(start + Duration::from_secs(4));

        assert!(
            (later.peak - 10.0).abs() < 0.1,
            "the old tick left the window: {later:?}"
        );
    }
}

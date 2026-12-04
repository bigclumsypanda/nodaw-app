use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use super::instance::Instance;

const MAX_IDLE: usize = 24;

const IDLE_FOR: Duration = Duration::from_secs(120);

const LOW_MEMORY_BYTES: u64 = 2 << 30;

const SHED_EVERY: Duration = Duration::from_secs(1);

const MAX_IDLE_LIVE: usize = 64;

const IDLE_FOR_LIVE: Duration = Duration::from_secs(600);

const LOW_MEMORY_BYTES_LIVE: u64 = 6 << 30;

struct Entry {
    instance: Arc<Instance>,
    idle_since: Option<Instant>,
}

pub struct WarmPool {
    entries: Mutex<Vec<Entry>>,
    max_idle: usize,
    idle_for: Duration,
    low_memory: u64,
    shed: Mutex<Option<Instant>>,
}

impl Default for WarmPool {
    fn default() -> Self {
        Self {
            entries: Mutex::default(),
            max_idle: MAX_IDLE,
            idle_for: IDLE_FOR,
            low_memory: LOW_MEMORY_BYTES,
            shed: Mutex::default(),
        }
    }
}

impl WarmPool {
    pub fn live() -> Self {
        Self {
            entries: Mutex::default(),
            max_idle: MAX_IDLE_LIVE,
            idle_for: IDLE_FOR_LIVE,
            low_memory: LOW_MEMORY_BYTES_LIVE,
            shed: Mutex::default(),
        }
    }

    pub fn keep(&self, instance: &Arc<Instance>) {
        self.entries.lock().expect("warm pool").push(Entry {
            instance: instance.clone(),
            idle_since: None,
        });
    }

    pub fn take(&self, identity: &str) -> Option<Arc<Instance>> {
        let mut entries = self.entries.lock().expect("warm pool");

        Self::mark(&mut entries);

        let entry = entries.iter_mut().find(|entry| {
            entry.idle_since.is_some()
                && usable(&entry.instance)
                && *entry.instance.identity.lock().expect("identity") == identity
        })?;

        // Under the pool's lock with only the pool holding it: no render can reach its stream while it is reset.
        let mut stream = entry.instance.audio.enter()?;

        stream.seek(0);

        if entry
            .instance
            .health
            .controllers
            .swap(false, Ordering::Relaxed)
        {
            stream.neutralize();
        }

        drop(stream);
        entry.instance.owner.store(0, Ordering::Release);
        entry.idle_since = None;

        Some(entry.instance.clone())
    }

    pub fn prune(&self) {
        let mut entries = self.entries.lock().expect("warm pool");

        Self::mark(&mut entries);

        let short = entries.iter().any(|entry| entry.idle_since.is_some())
            && self.may_shed()
            && crate::memory::available_bytes().is_some_and(|bytes| bytes < self.low_memory);

        let mut idle: Vec<(usize, Instant)> = entries
            .iter()
            .enumerate()
            .filter_map(|(index, entry)| entry.idle_since.map(|since| (index, since)))
            .collect();

        idle.sort_by_key(|(_, since)| *since);

        let surplus = idle.len().saturating_sub(self.max_idle) + usize::from(short);
        let oldest: Vec<usize> = idle.iter().take(surplus).map(|(index, _)| *index).collect();

        if short {
            *self.shed.lock().expect("shed") = Some(Instant::now());
        }

        let mut kept = Vec::new();
        let mut dropped = Vec::new();

        for (index, entry) in std::mem::take(&mut *entries).into_iter().enumerate() {
            let expired = oldest.contains(&index)
                || entry
                    .idle_since
                    .is_some_and(|since| since.elapsed() >= self.idle_for);

            if usable(&entry.instance) && !expired {
                kept.push(entry);
            } else {
                dropped.push(entry);
            }
        }

        *entries = kept;
        drop(entries);
        drop(dropped);
    }

    fn may_shed(&self) -> bool {
        self.shed
            .lock()
            .expect("shed")
            .is_none_or(|last| last.elapsed() >= SHED_EVERY)
    }

    pub fn forget(&self, identity: &str) {
        let mut entries = self.entries.lock().expect("warm pool");

        Self::mark(&mut entries);

        let (forgotten, kept): (Vec<Entry>, Vec<Entry>) = std::mem::take(&mut *entries)
            .into_iter()
            .partition(|entry| {
                entry.idle_since.is_some()
                    && *entry.instance.identity.lock().expect("identity") == identity
            });

        *entries = kept;
        drop(entries);
        drop(forgotten);
    }

    pub fn evict_one(&self) -> bool {
        let mut entries = self.entries.lock().expect("warm pool");

        Self::mark(&mut entries);

        let oldest = entries
            .iter()
            .enumerate()
            .filter_map(|(index, entry)| entry.idle_since.map(|since| (index, since)))
            .min_by_key(|(_, since)| *since)
            .map(|(index, _)| index);

        let evicted = oldest.map(|index| entries.swap_remove(index));

        drop(entries);

        evicted.is_some()
    }

    #[cfg(test)]
    pub fn idle(&self) -> usize {
        let mut entries = self.entries.lock().expect("warm pool");

        Self::mark(&mut entries);
        entries
            .iter()
            .filter(|entry| entry.idle_since.is_some())
            .count()
    }

    fn mark(entries: &mut [Entry]) {
        for entry in entries {
            let idle = Arc::strong_count(&entry.instance) == 1;

            match (idle, entry.idle_since) {
                (true, None) => entry.idle_since = Some(Instant::now()),
                (false, Some(_)) => entry.idle_since = None,
                _ => {}
            }
        }
    }
}

fn usable(instance: &Instance) -> bool {
    !instance.crashed()
        && !instance.editor_open.load(Ordering::Acquire)
        && instance.health.alive.load(Ordering::Acquire)
        && !instance.health.abandoned.load(Ordering::Relaxed)
        && !instance.health.tainted.load(Ordering::Relaxed)
}

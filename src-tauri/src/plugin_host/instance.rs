use std::cell::UnsafeCell;
use std::collections::VecDeque;
use std::ops::{Deref, DerefMut};
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

use nodaw_plugin_ipc::client::Helper;
use nodaw_plugin_ipc::ring::RingControl;
use nodaw_plugin_ipc::timeouts::Timeouts;

use super::stream::{Health, Mode, Stream};

pub const TAIL_UNKNOWN: u32 = u32::MAX - 1;
pub const TAIL_INFINITE: u32 = u32::MAX;

const LOG_LINES: usize = 16;

pub struct AudioCell {
    entered: AtomicBool,
    stream: UnsafeCell<Stream>,
}

// SAFETY: the stream is reached only through `AudioGuard`, which the
// `entered` flag hands to one thread at a time (acquire/release).
unsafe impl Sync for AudioCell {}

impl AudioCell {
    pub fn new(stream: Stream) -> Self {
        Self {
            entered: AtomicBool::new(false),
            stream: UnsafeCell::new(stream),
        }
    }

    pub fn enter(&self) -> Option<AudioGuard<'_>> {
        self.entered
            .compare_exchange(false, true, Ordering::Acquire, Ordering::Relaxed)
            .ok()?;

        Some(AudioGuard { cell: self })
    }
}

pub struct AudioGuard<'a> {
    cell: &'a AudioCell,
}

impl Deref for AudioGuard<'_> {
    type Target = Stream;

    fn deref(&self) -> &Stream {
        // SAFETY: this guard holds the cell's only entry.
        unsafe { &*self.cell.stream.get() }
    }
}

impl DerefMut for AudioGuard<'_> {
    fn deref_mut(&mut self) -> &mut Stream {
        // SAFETY: this guard holds the cell's only entry.
        unsafe { &mut *self.cell.stream.get() }
    }
}

impl Drop for AudioGuard<'_> {
    fn drop(&mut self) {
        self.cell.entered.store(false, Ordering::Release);
    }
}

pub struct ParamTable {
    entries: Vec<(u32, AtomicU64)>,
}

impl ParamTable {
    pub fn new(mut values: Vec<(u32, f64)>) -> Self {
        values.sort_by_key(|(id, _)| *id);
        values.dedup_by_key(|(id, _)| *id);

        Self {
            entries: values
                .into_iter()
                .map(|(id, value)| (id, AtomicU64::new(value.to_bits())))
                .collect(),
        }
    }

    pub fn get(&self, id: u32) -> Option<f64> {
        let index = self
            .entries
            .binary_search_by_key(&id, |(entry, _)| *entry)
            .ok()?;

        Some(f64::from_bits(
            self.entries[index].1.load(Ordering::Relaxed),
        ))
    }

    pub fn set(&self, id: u32, value: f64) -> bool {
        match self.entries.binary_search_by_key(&id, |(entry, _)| *entry) {
            Ok(index) => {
                self.entries[index]
                    .1
                    .store(value.to_bits(), Ordering::Relaxed);

                true
            }
            Err(_) => false,
        }
    }

    pub fn iter(&self) -> impl Iterator<Item = (u32, f64)> + '_ {
        self.entries
            .iter()
            .map(|(id, value)| (*id, f64::from_bits(value.load(Ordering::Relaxed))))
    }
}

pub struct Reservation {
    count: Arc<AtomicUsize>,
}

impl Reservation {
    pub fn take(count: &Arc<AtomicUsize>, limit: usize) -> Option<Self> {
        count
            .fetch_update(Ordering::AcqRel, Ordering::Acquire, |taken| {
                (taken < limit).then_some(taken + 1)
            })
            .ok()?;

        Some(Self {
            count: count.clone(),
        })
    }
}

impl Drop for Reservation {
    fn drop(&mut self) {
        self.count.fetch_sub(1, Ordering::AcqRel);
    }
}

#[derive(Default)]
pub struct Diagnostics {
    pub logs: VecDeque<String>,
    pub state_dirty: bool,
    pub warning: Option<String>,
    pub last_misses: u64,
    pub crash_reported: bool,
}

impl Diagnostics {
    pub fn log(&mut self, line: String) {
        if self.logs.len() == LOG_LINES {
            self.logs.pop_front();
        }

        self.logs.push_back(line);
    }
}

#[derive(Debug, Default)]
pub struct EditLog {
    pub params: std::collections::BTreeSet<u32>,
    pub state: bool,
}

pub struct Instance {
    pub id: u64,
    pub plugin_id: String,
    pub file: String,
    pub mode: Mode,
    pub offline_render: bool,
    pub identity: Mutex<String>,
    pub audio: AudioCell,
    pub owner: AtomicU64,
    pub latency: AtomicU32,
    pub tail: AtomicU32,
    pub params: ParamTable,
    pub baseline: Mutex<Vec<(u32, f64)>>,
    pub editor_open: AtomicBool,
    pub edits: Mutex<EditLog>,
    pub health: Arc<Health>,
    pub ring: RingControl,
    pub control: Mutex<Helper>,
    pub node: Mutex<Option<String>>,
    pub diagnostics: Mutex<Diagnostics>,
    pub counted: AtomicBool,
    pub crash_message: String,
    pub timeouts: Timeouts,
    _reservation: Reservation,
}

pub struct InstanceParts {
    pub id: u64,
    pub plugin_id: String,
    pub file: String,
    pub mode: Mode,
    pub offline_render: bool,
    pub identity: String,
    pub stream: Stream,
    pub latency: u32,
    pub tail: Option<u32>,
    pub values: Vec<(u32, f64)>,
    pub baseline: Vec<(u32, f64)>,
    pub health: Arc<Health>,
    pub ring: RingControl,
    pub helper: Helper,
    pub node: Option<String>,
    pub reservation: Reservation,
    pub timeouts: Timeouts,
}

impl Instance {
    pub fn new(parts: InstanceParts) -> Self {
        Self {
            crash_message: format!("plugin {} crashed or stopped responding", parts.plugin_id),
            id: parts.id,
            plugin_id: parts.plugin_id,
            file: parts.file,
            mode: parts.mode,
            offline_render: parts.offline_render,
            identity: Mutex::new(parts.identity),
            audio: AudioCell::new(parts.stream),
            owner: AtomicU64::new(0),
            latency: AtomicU32::new(parts.latency),
            tail: AtomicU32::new(parts.tail.unwrap_or(TAIL_UNKNOWN)),
            params: ParamTable::new(parts.values),
            baseline: Mutex::new(parts.baseline),
            editor_open: AtomicBool::new(false),
            edits: Mutex::new(EditLog::default()),
            health: parts.health,
            ring: parts.ring,
            control: Mutex::new(parts.helper),
            node: Mutex::new(parts.node),
            diagnostics: Mutex::new(Diagnostics::default()),
            counted: AtomicBool::new(false),
            timeouts: parts.timeouts,
            _reservation: parts.reservation,
        }
    }

    pub fn desired(&self, plan: &[(u32, f64)]) -> Vec<(u32, f64)> {
        let mut desired = self.baseline.lock().expect("baseline").clone();

        for (id, value) in plan {
            match desired.binary_search_by_key(id, |(entry, _)| *entry) {
                Ok(index) => desired[index].1 = *value,
                Err(index) => desired.insert(index, (*id, *value)),
            }
        }

        desired
    }

    pub fn crashed(&self) -> bool {
        self.health.crashed.load(Ordering::Relaxed)
    }

    pub fn node(&self) -> Option<String> {
        self.node.lock().expect("node").clone()
    }
}

impl Drop for Instance {
    fn drop(&mut self) {
        if self.editor_open.load(Ordering::Acquire) {
            if let Some(node) = self.node() {
                super::events::emit(super::events::PluginEvent::EditorClosed { node });
            }
        }
    }
}

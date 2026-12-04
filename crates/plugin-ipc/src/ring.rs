use std::fs::OpenOptions;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};
use std::time::{Duration, Instant};

use memmap2::MmapMut;

use crate::wake;

mod claimed;
mod event;

pub use claimed::{BlockView, Claimed};
pub use event::{
    RingEvent, EVENT_MIDI, EVENT_NOTE_EXPRESSION, EVENT_NOTE_OFF, EVENT_NOTE_ON, EVENT_PARAM,
    EXPRESSION_BRIGHTNESS, EXPRESSION_EXPRESSION, EXPRESSION_PAN, EXPRESSION_PRESSURE,
    EXPRESSION_TUNING, EXPRESSION_VIBRATO, EXPRESSION_VOLUME,
};

// Bump on any change to the ring layout or control messages; the ring refuses a mismatch.
pub const PROTOCOL_VERSION: u32 = 8;
const MAGIC: u32 = 0x4e44_5052;

pub const MAX_BLOCK: usize = 1_024;

pub const SLOTS: usize = 64;

pub const MAX_EVENTS: usize = 256;

const FREE: u32 = 0;
const REQUESTED: u32 = 1;
const BUSY: u32 = 2;
const DONE: u32 = 3;
const WRITING: u32 = 4;

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Transport {
    pub tempo: f64,
    pub beats: f64,
    pub bar_start: f64,
    pub bar: i32,
    pub playing: u32,
    pub numerator: u16,
    pub denominator: u16,
    pub reserved: u32,
}

#[repr(C)]
struct Header {
    magic: u32,
    version: u32,
    slots: u32,
    max_block: u32,
    doorbell: AtomicU32,
    done_bell: AtomicU32,
    stop: AtomicU32,
    reset_seq: AtomicU32,
    busy_ns: AtomicU64,
    processed: AtomicU64,
    audio_allocations: AtomicU64,
}

#[repr(C)]
struct Slot {
    state: AtomicU32,
    seq: AtomicU32,
    published_ns: AtomicU64,
    done_ns: AtomicU64,
    position: u64,
    frames: u32,
    event_count: u32,
    transport: Transport,
    events: [RingEvent; MAX_EVENTS],
    input: [[f32; MAX_BLOCK]; 2],
    output: [[f32; MAX_BLOCK]; 2],
}

// Atomic fields only: a shared reference to the whole `Slot` would freeze its plain buffers while their owner writes them.
struct SlotAtomics<'a> {
    state: &'a AtomicU32,
    seq: &'a AtomicU32,
    published_ns: &'a AtomicU64,
    done_ns: &'a AtomicU64,
}

#[repr(C)]
struct Page {
    header: Header,
    slots: [Slot; SLOTS],
}

pub struct BlockRequest<'a> {
    pub seq: u32,
    pub position: u64,
    pub frames: usize,
    pub transport: Transport,
    pub events: &'a [RingEvent],
    pub input: Option<(&'a [f32], &'a [f32])>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Published {
    Sent,
    SlotBusy,
}

struct Mapping {
    _map: MmapMut,
    page: *mut Page,
    path: PathBuf,
    bells: wake::Bells,
}

// SAFETY: the mapping may move to another thread with its owner; it is never
// shared between threads (no `Sync`), and the other process follows the slot
// protocol.
unsafe impl Send for Mapping {}

impl Mapping {
    fn create(path: &Path) -> io::Result<Self> {
        wake::prepare();

        let file = OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(true)
            .open(path)?;

        file.set_len(std::mem::size_of::<Page>() as u64)?;

        let mapping = Self::map(&file, path)?;

        // SAFETY: a fresh zeroed mapping is a valid `Page`; nobody else maps it yet.
        unsafe {
            let header = mapping.header_raw();

            (*header).magic = MAGIC;
            (*header).version = PROTOCOL_VERSION;
            (*header).slots = SLOTS as u32;
            (*header).max_block = MAX_BLOCK as u32;
        }

        Ok(mapping)
    }

    fn open(path: &Path) -> io::Result<Self> {
        wake::prepare();

        let file = OpenOptions::new().read(true).write(true).open(path)?;

        if file.metadata()?.len() != std::mem::size_of::<Page>() as u64 {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "ring size does not match this protocol",
            ));
        }

        let mapping = Self::map(&file, path)?;
        // SAFETY: the mapping has the size of `Page`; these header fields are plain integers.
        let (magic, version) = unsafe {
            (
                (*mapping.header_raw()).magic,
                (*mapping.header_raw()).version,
            )
        };

        if magic != MAGIC || version != PROTOCOL_VERSION {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                format!("ring protocol {version}, expected {PROTOCOL_VERSION}"),
            ));
        }

        Ok(mapping)
    }

    fn map(file: &std::fs::File, path: &Path) -> io::Result<Self> {
        // SAFETY: the file is private to one parent/helper pair and sized for `Page`.
        let mut map = unsafe { MmapMut::map_mut(file)? };
        let page = map.as_mut_ptr().cast::<Page>();

        Ok(Self {
            _map: map,
            page,
            path: path.to_path_buf(),
            bells: wake::Bells::for_ring(path)?,
        })
    }

    fn header_raw(&self) -> *mut Header {
        // SAFETY: `page` points into the live mapping.
        unsafe { std::ptr::addr_of_mut!((*self.page).header) }
    }

    fn header(&self) -> &Header {
        // SAFETY: shared access to the header goes through its atomics.
        unsafe { &*self.header_raw() }
    }

    fn slot_raw(&self, index: usize) -> *mut Slot {
        // SAFETY: the index is reduced modulo `SLOTS`.
        unsafe { std::ptr::addr_of_mut!((*self.page).slots[index % SLOTS]) }
    }

    fn slot(&self, index: usize) -> SlotAtomics<'_> {
        // SAFETY: only the atomics are borrowed, never the plain fields that
        // the slot's current owner may mutate through `slot_raw`.
        unsafe {
            let raw = self.slot_raw(index);

            SlotAtomics {
                state: &*std::ptr::addr_of!((*raw).state),
                seq: &*std::ptr::addr_of!((*raw).seq),
                published_ns: &*std::ptr::addr_of!((*raw).published_ns),
                done_ns: &*std::ptr::addr_of!((*raw).done_ns),
            }
        }
    }

    fn wake_helper(&self) {
        self.header().doorbell.fetch_add(1, Ordering::Release);
        self.bells
            .wake(wake::Bell::Request, &self.header().doorbell);
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct RingStats {
    pub busy_ns: u64,
    pub processed: u64,
    pub audio_allocations: u64,
}

/// ```compile_fail
/// // A producer cannot be shared between threads (it is not `Sync`).
/// fn shared<T: Sync>() {}
/// shared::<nodaw_plugin_ipc::ring::RingProducer>();
/// ```
pub struct RingProducer {
    mapping: Mapping,
}

impl RingProducer {
    pub fn create(path: &Path) -> io::Result<Self> {
        Ok(Self {
            mapping: Mapping::create(path)?,
        })
    }

    pub fn path(&self) -> &Path {
        &self.mapping.path
    }

    pub fn publish(&mut self, request: &BlockRequest) -> Published {
        let index = request.seq as usize % SLOTS;
        let slot = self.mapping.slot(index);
        let claimed = [FREE, DONE].iter().any(|from| {
            slot.state
                .compare_exchange(*from, WRITING, Ordering::Acquire, Ordering::Relaxed)
                .is_ok()
        });

        if !claimed {
            return Published::SlotBusy;
        }

        let frames = request.frames.min(MAX_BLOCK);
        let count = request.events.len().min(MAX_EVENTS);

        // SAFETY: WRITING gives the parent the slot's plain fields; references
        // are taken to those fields only, never to the atomics.
        unsafe {
            let raw = self.mapping.slot_raw(index);
            let events = &mut *std::ptr::addr_of_mut!((*raw).events);
            let input = &mut *std::ptr::addr_of_mut!((*raw).input);

            (*raw).position = request.position;
            (*raw).frames = frames as u32;
            (*raw).transport = request.transport;
            (*raw).event_count = count as u32;
            events[..count].copy_from_slice(&request.events[..count]);

            match request.input {
                Some((left, right)) => {
                    input[0][..frames].copy_from_slice(&left[..frames]);
                    input[1][..frames].copy_from_slice(&right[..frames]);
                }
                None => {
                    input[0][..frames].fill(0.0);
                    input[1][..frames].fill(0.0);
                }
            }
        }

        slot.seq.store(request.seq, Ordering::Relaxed);
        slot.published_ns
            .store(wake::monotonic_ns(), Ordering::Relaxed);
        slot.state.store(REQUESTED, Ordering::Release);
        self.mapping.wake_helper();

        Published::Sent
    }

    pub fn collect(&mut self, seq: u32, left: &mut [f32], right: &mut [f32]) -> bool {
        let index = seq as usize % SLOTS;
        let slot = self.mapping.slot(index);

        if slot.seq.load(Ordering::Relaxed) != seq
            || slot
                .state
                .compare_exchange(DONE, WRITING, Ordering::Acquire, Ordering::Relaxed)
                .is_err()
        {
            return false;
        }

        // SAFETY: the parent owns the slot (WRITING) while it copies.
        unsafe {
            let raw = self.mapping.slot_raw(index);
            let output = &*std::ptr::addr_of!((*raw).output);
            let frames = ((*raw).frames as usize).min(left.len()).min(right.len());

            left[..frames].copy_from_slice(&output[0][..frames]);
            right[..frames].copy_from_slice(&output[1][..frames]);
        }

        slot.state.store(FREE, Ordering::Release);

        true
    }

    pub fn wait_collect(
        &mut self,
        seq: u32,
        left: &mut [f32],
        right: &mut [f32],
        timeout: Option<Duration>,
    ) -> bool {
        let deadline = timeout.map(|timeout| Instant::now() + timeout);

        loop {
            let bell = self.mapping.header().done_bell.load(Ordering::Acquire);

            if self.collect(seq, left, right) {
                return true;
            }

            let remaining = match deadline {
                Some(deadline) => match deadline.checked_duration_since(Instant::now()) {
                    Some(remaining) => Some(remaining),
                    None => return false,
                },
                None => Some(Duration::from_millis(50)),
            };

            self.mapping.bells.wait(
                wake::Bell::Done,
                &self.mapping.header().done_bell,
                bell,
                remaining,
            );
        }
    }

    pub fn result_latency_ns(&self, seq: u32) -> Option<u64> {
        let slot = self.mapping.slot(seq as usize % SLOTS);

        (slot.seq.load(Ordering::Relaxed) == seq).then(|| {
            slot.done_ns
                .load(Ordering::Relaxed)
                .saturating_sub(slot.published_ns.load(Ordering::Relaxed))
        })
    }

    pub fn request_reset(&mut self) {
        self.cancel_pending();
        self.mapping
            .header()
            .reset_seq
            .fetch_add(1, Ordering::Release);
        self.mapping.wake_helper();
    }

    pub fn cancel_pending(&mut self) {
        for index in 0..SLOTS {
            let _ = self.mapping.slot(index).state.compare_exchange(
                REQUESTED,
                FREE,
                Ordering::AcqRel,
                Ordering::Relaxed,
            );
        }
    }

    pub fn request_wake(&self) {
        self.mapping.wake_helper();
    }

    pub fn request_stop(&self) {
        self.mapping.header().stop.store(1, Ordering::Release);
        self.mapping.wake_helper();
    }

    pub fn stats(&self) -> RingStats {
        stats(&self.mapping)
    }

    pub fn control(&self) -> io::Result<RingControl> {
        Ok(RingControl {
            mapping: Mapping::open(&self.mapping.path)?,
        })
    }

    pub fn size(&self) -> usize {
        std::mem::size_of::<Page>()
    }
}

fn stats(mapping: &Mapping) -> RingStats {
    let header = mapping.header();

    RingStats {
        busy_ns: header.busy_ns.load(Ordering::Relaxed),
        processed: header.processed.load(Ordering::Relaxed),
        audio_allocations: header.audio_allocations.load(Ordering::Relaxed),
    }
}

pub struct RingControl {
    mapping: Mapping,
}

// SAFETY: only the header's atomics are touched through a shared reference.
unsafe impl Sync for RingControl {}

impl RingControl {
    pub fn stats(&self) -> RingStats {
        stats(&self.mapping)
    }

    pub fn request_wake(&self) {
        self.mapping.wake_helper();
    }

    pub fn request_stop(&self) {
        self.mapping.header().stop.store(1, Ordering::Release);
        self.mapping.wake_helper();
    }

    pub fn path(&self) -> &Path {
        &self.mapping.path
    }
}

pub struct RingConsumer {
    mapping: Mapping,
}

impl RingConsumer {
    pub fn open(path: &Path) -> io::Result<Self> {
        Ok(Self {
            mapping: Mapping::open(path)?,
        })
    }

    pub fn stop_requested(&self) -> bool {
        self.mapping.header().stop.load(Ordering::Acquire) != 0
    }

    pub fn doorbell(&self) -> u32 {
        self.mapping.header().doorbell.load(Ordering::Acquire)
    }

    pub fn reset_seq(&self) -> u32 {
        self.mapping.header().reset_seq.load(Ordering::Acquire)
    }

    pub fn wait_for_work(&self, seen: u32, timeout: Option<Duration>) {
        self.mapping.bells.wait(
            wake::Bell::Request,
            &self.mapping.header().doorbell,
            seen,
            timeout,
        );
    }

    /// ```compile_fail
    /// # fn two(consumer: &mut nodaw_plugin_ipc::ring::RingConsumer) {
    /// let first = consumer.claim();
    /// let second = consumer.claim(); // the first block is still claimed
    /// drop((first, second));
    /// # }
    /// ```
    pub fn claim(&mut self) -> Option<Claimed<'_>> {
        loop {
            let index = (0..SLOTS)
                .filter(|index| {
                    self.mapping.slot(*index).state.load(Ordering::Acquire) == REQUESTED
                })
                .min_by_key(|index| self.mapping.slot(*index).seq.load(Ordering::Relaxed))?;
            let slot = self.mapping.slot(index);

            if slot
                .state
                .compare_exchange(REQUESTED, BUSY, Ordering::AcqRel, Ordering::Relaxed)
                .is_err()
            {
                continue;
            }

            let seq = slot.seq.load(Ordering::Relaxed);
            let reset_seq = self.mapping.header().reset_seq.load(Ordering::Acquire);

            // SAFETY: BUSY gives the helper the slot's plain fields until the
            // `Claimed` that borrows this consumer is finished or dropped.
            let view = unsafe {
                let raw = self.mapping.slot_raw(index);
                let frames = ((*raw).frames as usize).min(MAX_BLOCK);
                let count = ((*raw).event_count as usize).min(MAX_EVENTS);
                let input = &*std::ptr::addr_of!((*raw).input);
                let output = &mut *std::ptr::addr_of_mut!((*raw).output);
                let events = &*std::ptr::addr_of!((*raw).events);
                let [left, right] = output;

                BlockView {
                    seq,
                    reset_seq,
                    position: (*raw).position,
                    frames,
                    transport: (*raw).transport,
                    events: &events[..count],
                    input: [&input[0][..frames], &input[1][..frames]],
                    output: [&mut left[..frames], &mut right[..frames]],
                }
            };

            return Some(Claimed::new(&self.mapping, index, view));
        }
    }

    pub fn record_allocations(&self, count: u64) {
        self.mapping
            .header()
            .audio_allocations
            .store(count, Ordering::Relaxed);
    }

    pub fn waker(&self) -> io::Result<RingWaker> {
        Ok(RingWaker {
            mapping: Mapping::open(&self.mapping.path)?,
        })
    }
}

pub struct RingWaker {
    mapping: Mapping,
}

impl RingWaker {
    pub fn wake(&self) {
        self.mapping.wake_helper();
    }

    pub fn stop(&self) {
        self.mapping.header().stop.store(1, Ordering::Release);
        self.mapping.wake_helper();
    }
}

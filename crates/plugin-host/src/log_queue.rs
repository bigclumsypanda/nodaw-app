use std::cell::UnsafeCell;
use std::sync::atomic::{AtomicU32, AtomicU8, Ordering};

const SLOTS: usize = 32;
const TEXT: usize = 240;

const FREE: u8 = 0;
const WRITING: u8 = 1;
const READY: u8 = 2;
const READING: u8 = 3;

struct Slot {
    state: AtomicU8,
    severity: UnsafeCell<u8>,
    length: UnsafeCell<usize>,
    text: UnsafeCell<[u8; TEXT]>,
}

pub struct LogQueue {
    slots: [Slot; SLOTS],
    dropped: AtomicU32,
}

// SAFETY: a slot's cells are touched only by the thread that moved its state
// to WRITING or READING; the state's acquire/release orders the data.
unsafe impl Sync for LogQueue {}

impl LogQueue {
    pub fn new() -> Self {
        Self {
            slots: std::array::from_fn(|_| Slot {
                state: AtomicU8::new(FREE),
                severity: UnsafeCell::new(0),
                length: UnsafeCell::new(0),
                text: UnsafeCell::new([0; TEXT]),
            }),
            dropped: AtomicU32::new(0),
        }
    }

    pub fn push(&self, severity: u8, message: &str) {
        let Some(slot) = self.slots.iter().find(|slot| {
            slot.state
                .compare_exchange(FREE, WRITING, Ordering::Acquire, Ordering::Relaxed)
                .is_ok()
        }) else {
            self.dropped.fetch_add(1, Ordering::Relaxed);

            return;
        };
        let mut length = message.len().min(TEXT);

        while !message.is_char_boundary(length) {
            length -= 1;
        }

        // SAFETY: WRITING makes this thread the slot's only user.
        unsafe {
            let text = &mut *slot.text.get();

            text[..length].copy_from_slice(&message.as_bytes()[..length]);
            *slot.length.get() = length;
            *slot.severity.get() = severity;
        }

        slot.state.store(READY, Ordering::Release);
    }

    pub fn drain(&self, mut line: impl FnMut(u8, &str)) {
        for slot in &self.slots {
            if slot
                .state
                .compare_exchange(READY, READING, Ordering::Acquire, Ordering::Relaxed)
                .is_err()
            {
                continue;
            }

            // SAFETY: READING makes this thread the slot's only user; the
            // writer cut the text at a character boundary.
            unsafe {
                let text = &*slot.text.get();
                let text = &text[..*slot.length.get()];

                line(
                    *slot.severity.get(),
                    std::str::from_utf8(text).unwrap_or("?"),
                );
            }

            slot.state.store(FREE, Ordering::Release);
        }
    }

    pub fn take_dropped(&self) -> u32 {
        self.dropped.swap(0, Ordering::Relaxed)
    }
}

use std::cell::{Cell, UnsafeCell};
use std::marker::PhantomData;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;

struct Ring<T> {
    slots: Box<[UnsafeCell<Option<T>>]>,
    capacity: usize,
    head: AtomicUsize,
    tail: AtomicUsize,
}

// SAFETY: only the producer writes the head slot and only the consumer reads
// it (and vice versa for the tail); the `Option` hand-off is synchronised by
// the release/acquire pairs below.
unsafe impl<T: Send> Sync for Ring<T> {}

// Deliberately `!Sync` (with `try_push(&mut self)`), so two threads cannot race the producer through safe code.
pub struct Producer<T> {
    ring: Arc<Ring<T>>,
    _not_sync: PhantomData<Cell<()>>,
}

pub struct Consumer<T> {
    ring: Arc<Ring<T>>,
    _not_sync: PhantomData<Cell<()>>,
}

pub fn bounded<T: Send>(capacity: usize) -> (Producer<T>, Consumer<T>) {
    let capacity = capacity.max(1);
    let mut slots = Vec::with_capacity(capacity);

    for _ in 0..capacity {
        slots.push(UnsafeCell::new(None));
    }

    let ring = Arc::new(Ring {
        slots: slots.into_boxed_slice(),
        capacity,
        head: AtomicUsize::new(0),
        tail: AtomicUsize::new(0),
    });

    (
        Producer {
            ring: Arc::clone(&ring),
            _not_sync: PhantomData,
        },
        Consumer {
            ring,
            _not_sync: PhantomData,
        },
    )
}

impl<T> Producer<T> {
    pub fn capacity(&self) -> usize {
        self.ring.capacity
    }

    pub fn try_push(&mut self, value: T) -> Result<(), T> {
        let head = self.ring.head.load(Ordering::Relaxed);
        let tail = self.ring.tail.load(Ordering::Acquire);

        if head.wrapping_sub(tail) >= self.ring.capacity {
            return Err(value);
        }

        let slot = head % self.ring.capacity;

        // SAFETY: only the producer writes this slot, and it is empty because
        // the consumer published `tail` past it.
        unsafe {
            *self.ring.slots[slot].get() = Some(value);
        }

        self.ring
            .head
            .store(head.wrapping_add(1), Ordering::Release);

        Ok(())
    }
}

impl<T> Consumer<T> {
    pub fn capacity(&self) -> usize {
        self.ring.capacity
    }

    pub fn try_pop(&mut self) -> Option<T> {
        let tail = self.ring.tail.load(Ordering::Relaxed);
        let head = self.ring.head.load(Ordering::Acquire);

        if tail == head {
            return None;
        }

        let slot = tail % self.ring.capacity;

        // SAFETY: only the consumer reads this slot, and the producer's
        // release store published the value.
        let value = unsafe { (*self.ring.slots[slot].get()).take() };
        self.ring
            .tail
            .store(tail.wrapping_add(1), Ordering::Release);

        value
    }
}

#[cfg(test)]
mod tests {
    use super::bounded;

    #[test]
    fn pushes_and_pops_in_order_with_a_bounded_overflow() {
        let (mut producer, mut consumer) = bounded::<u32>(2);

        assert_eq!(producer.capacity(), 2);
        assert!(producer.try_push(1).is_ok());
        assert!(producer.try_push(2).is_ok());
        assert_eq!(producer.try_push(3), Err(3));
        assert_eq!(consumer.try_pop(), Some(1));
        assert!(producer.try_push(3).is_ok());
        assert_eq!(consumer.try_pop(), Some(2));
        assert_eq!(consumer.try_pop(), Some(3));
        assert_eq!(consumer.try_pop(), None);
    }

    #[test]
    fn a_zero_capacity_queue_still_holds_one_value() {
        let (mut producer, mut consumer) = bounded::<u8>(0);

        assert_eq!(producer.capacity(), 1);
        assert!(producer.try_push(1).is_ok());
        assert_eq!(producer.try_push(2), Err(2));
        assert_eq!(consumer.try_pop(), Some(1));
    }
}

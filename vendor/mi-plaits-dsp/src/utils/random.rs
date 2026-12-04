//! Fast 16-bit pseudo random number generator.

// Based on MIT-licensed code (c) 2012 by Olivier Gillet (ol.gillet@gmail.com)

// NoDAW: the state is thread-local on native targets (see ../../NODAW.txt).

#[cfg(not(target_arch = "wasm32"))]
mod storage {
    use core::cell::Cell;

    std::thread_local! {
        static RNG_STATE: Cell<u32> = const { Cell::new(0x21) };
    }

    #[inline]
    pub fn load() -> u32 {
        RNG_STATE.with(Cell::get)
    }

    #[inline]
    pub fn store(value: u32) {
        RNG_STATE.with(|state| state.set(value));
    }
}

#[cfg(target_arch = "wasm32")]
mod storage {
    use core::sync::atomic::{AtomicU32, Ordering};

    static RNG_STATE: AtomicU32 = AtomicU32::new(0x21);

    #[inline]
    pub fn load() -> u32 {
        RNG_STATE.load(Ordering::Relaxed)
    }

    #[inline]
    pub fn store(value: u32) {
        RNG_STATE.store(value, Ordering::Relaxed);
    }
}

/// NoDAW (NODAW.txt): the current state, read without advancing the stream,
/// so an instrument can save its own stream after a render.
#[inline]
pub fn state() -> u32 {
    storage::load()
}

#[inline]
pub fn seed(seed: u32) {
    storage::store(seed);
}

#[inline]
pub fn get_word() -> u32 {
    storage::store(
        storage::load()
            .wrapping_mul(1664525)
            .wrapping_add(1013904223),
    );
    state()
}

#[inline]
pub fn get_sample() -> i16 {
    (get_word() >> 16) as i16
}

#[inline]
pub fn get_float() -> f32 {
    get_word() as f32 / 4294967296.0
}

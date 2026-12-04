use std::alloc::{alloc_zeroed, handle_alloc_error, Layout};

pub type F32 = f32;
pub type FaustFloat = F32;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct ParamIndex(pub i32);

pub trait UI<T> {
    fn open_vertical_box(&mut self, label: &str) {
        let _ = label;
    }

    fn close_box(&mut self) {}

    fn add_button(&mut self, label: &str, param: ParamIndex) {
        let _ = (label, param);
    }

    fn add_horizontal_slider(
        &mut self,
        label: &str,
        param: ParamIndex,
        init: T,
        min: T,
        max: T,
        step: T,
    ) {
        let _ = (label, param, init, min, max, step);
    }
}

pub trait Meta {
    fn declare(&mut self, key: &str, value: &str);
}

/// # Safety
///
/// Implement only for structs made of f32/i32 scalars and arrays; the
/// generator checks this before it writes the impl.
pub unsafe trait Zeroed: Sized {}

// Zeroed on the heap without a stack temporary: delay lines run to megabytes, too big for an audio or wasm stack.
pub fn boxed<T: Zeroed>() -> Box<T> {
    let layout = Layout::new::<T>();

    // SAFETY: `T: Zeroed` makes the zeroed allocation a valid `T`; the layout
    // is the type's own, and a zero-sized `T` never reaches here (every
    // generated struct holds its sample rate).
    unsafe {
        let pointer = alloc_zeroed(layout).cast::<T>();

        if pointer.is_null() {
            handle_alloc_error(layout);
        }

        Box::from_raw(pointer)
    }
}

#[derive(Default)]
pub struct LicenceDeclarations(pub Vec<(String, String)>);

impl Meta for LicenceDeclarations {
    fn declare(&mut self, key: &str, value: &str) {
        if key.ends_with(":license") || key.ends_with(":licence") {
            self.0.push((key.to_owned(), value.to_owned()));
        }
    }
}

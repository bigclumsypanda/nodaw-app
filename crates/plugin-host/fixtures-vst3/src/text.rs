use std::ffi::c_char;

use vst3::Steinberg::Vst::TChar;

pub fn copy(text: &str, target: &mut [c_char]) {
    let count = text.len().min(target.len() - 1);

    for (slot, byte) in target.iter_mut().zip(text.bytes().take(count)) {
        *slot = byte as c_char;
    }

    target[count] = 0;
}

pub fn wide(text: &str, target: &mut [TChar]) {
    let mut count = 0;

    let room = target.len() - 1;

    for (slot, unit) in target.iter_mut().take(room).zip(text.encode_utf16()) {
        *slot = unit as TChar;
        count += 1;
    }

    target[count] = 0;
}

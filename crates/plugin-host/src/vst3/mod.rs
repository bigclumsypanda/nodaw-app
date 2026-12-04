// The bindings' enum types are `i32` with MSVC and `u32` elsewhere: a cast may convert on one platform only.
#![allow(clippy::unnecessary_cast)]

mod audio;
mod buffers;
mod com;
mod editor;
mod instance;
mod module;
mod params;
mod plugin;
mod presets;
mod scan;
mod state;

pub use plugin::Vst3Plugin;
pub use scan::scan;

use vst3::Steinberg::{char16, TUID};

pub const ID_PREFIX: &str = "vst3.";

pub fn uid_string(uid: &TUID) -> String {
    let [a, b, c, d] = uid_words(uid);

    format!("{a:08X}{b:08X}{c:08X}{d:08X}")
}

pub fn parse_uid(text: &str) -> Option<TUID> {
    let hex = text.strip_prefix(ID_PREFIX).unwrap_or(text);

    if hex.len() != 32 || !hex.is_ascii() {
        return None;
    }

    let word = |index: usize| u32::from_str_radix(&hex[index * 8..index * 8 + 8], 16).ok();

    Some(vst3::uid(word(0)?, word(1)?, word(2)?, word(3)?))
}

// The byte order differs on Windows, where TUIDs are COM GUIDs.
fn uid_words(uid: &TUID) -> [u32; 4] {
    let byte = |index: usize| uid[index] as u8;
    let big = |index: usize| {
        u32::from_be_bytes([
            byte(index),
            byte(index + 1),
            byte(index + 2),
            byte(index + 3),
        ])
    };

    if cfg!(target_os = "windows") {
        [
            u32::from_le_bytes([byte(0), byte(1), byte(2), byte(3)]),
            u32::from_be_bytes([byte(5), byte(4), byte(7), byte(6)]),
            big(8),
            big(12),
        ]
    } else {
        [big(0), big(4), big(8), big(12)]
    }
}

pub fn c_text(chars: &[std::ffi::c_char]) -> String {
    let bytes: Vec<u8> = chars
        .iter()
        .take_while(|char| **char != 0)
        .map(|char| *char as u8)
        .collect();

    String::from_utf8_lossy(&bytes).trim().to_string()
}

pub fn wide_text(chars: &[char16]) -> String {
    let end = chars
        .iter()
        .position(|char| *char == 0)
        .unwrap_or(chars.len());

    String::from_utf16_lossy(&chars[..end]).trim().to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn class_ids_print_and_parse_as_fuid_strings() {
        let uid = vst3::uid(0x6E332252, 0x54224A00, 0xAA69301A, 0xF318797D);
        let text = uid_string(&uid);

        assert_eq!(text, "6E33225254224A00AA69301AF318797D");
        assert_eq!(parse_uid(&format!("{ID_PREFIX}{text}")), Some(uid));
        assert_eq!(parse_uid("vst3.not-a-class-id"), None);
    }
}

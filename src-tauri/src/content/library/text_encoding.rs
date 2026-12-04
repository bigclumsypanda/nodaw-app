use encoding_rs::{Encoding, SHIFT_JIS, UTF_8, WINDOWS_1252};

pub fn decode(bytes: &[u8]) -> (String, Option<&'static str>) {
    if let Some((encoding, length)) = Encoding::for_bom(bytes) {
        let (text, _) = encoding.decode_without_bom_handling(&bytes[length..]);

        return (
            text.into_owned(),
            (encoding != UTF_8).then(|| encoding.name()),
        );
    }

    if let Ok(text) = std::str::from_utf8(bytes) {
        return (text.to_owned(), None);
    }

    if let Some(text) = SHIFT_JIS.decode_without_bom_handling_and_without_replacement(bytes) {
        if text.chars().any(is_japanese) {
            return (text.into_owned(), Some(SHIFT_JIS.name()));
        }
    }

    let (text, _) = WINDOWS_1252.decode_without_bom_handling(bytes);

    (text.into_owned(), Some(WINDOWS_1252.name()))
}

fn is_japanese(c: char) -> bool {
    matches!(c, '\u{3040}'..='\u{30ff}' | '\u{4e00}'..='\u{9fff}' | '\u{ff61}'..='\u{ff9f}')
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn legacy_encodings_are_read_and_named() {
        let (japanese, encoding) = decode(&[0x83, 0x73, 0x83, 0x41, 0x83, 0x6d]);

        assert_eq!((japanese.as_str(), encoding), ("ピアノ", Some("Shift_JIS")));
        assert_eq!(
            decode(b"Caf\xe9"),
            ("Café".to_owned(), Some("windows-1252"))
        );
        assert_eq!(
            decode("\u{feff}<region>".as_bytes()),
            ("<region>".to_owned(), None)
        );
        assert_eq!(decode(b"plain"), ("plain".to_owned(), None));
    }
}

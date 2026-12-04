use super::juce;

const ROOT: &str = "<OB-Xf ";
const VERSION: &str = "ob-xf_version=\"";
const WRAPPED: &str = "single-program-format";
const EXTRA_STATE: &str = "<dawExtraState><DAWExtraState version=\"1\" selectedLFOIndex=\"0\" impliedScaleFactor=\"1.0\"/></dawExtraState>";

pub fn state(chunk: &[u8]) -> Vec<u8> {
    xml(chunk)
        .and_then(wrapped)
        .map_or_else(|| chunk.to_vec(), |xml| juce::xml_state(&xml))
}

fn xml(chunk: &[u8]) -> Option<&str> {
    if chunk.get(..4)? != b"VC2!" {
        return None;
    }

    let length = u32::from_le_bytes(chunk.get(4..8)?.try_into().ok()?) as usize;

    std::str::from_utf8(chunk.get(8..8usize.checked_add(length)?)?).ok()
}

fn wrapped(xml: &str) -> Option<String> {
    let start = xml.find(ROOT)?;
    let end = start + xml[start..].find("/>")?;
    let attributes = &xml[start + ROOT.len()..end];

    if attributes.contains(WRAPPED) {
        return None;
    }

    let version = attributes.find(VERSION)?;
    let value = version + VERSION.len();
    let close = value + attributes[value..].find('"')?;
    let program = format!("{}{}", &attributes[..version], &attributes[close + 1..]);

    Some(format!(
        "{ROOT}{} {WRAPPED}=\"1\"><program {}/>{EXTRA_STATE}</OB-Xf>",
        &attributes[version..=close],
        program.trim()
    ))
}

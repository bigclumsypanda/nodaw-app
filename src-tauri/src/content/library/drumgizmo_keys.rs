use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use roxmltree::Document;

use super::drumgizmo::read_xml;

pub(super) fn midimap(folder: &Path) -> BTreeMap<String, Vec<u8>> {
    let mut maps: BTreeMap<String, Vec<u8>> = BTreeMap::new();
    let Ok(entries) = fs::read_dir(folder) else {
        return maps;
    };
    let mut files: Vec<PathBuf> = entries
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| {
            path.extension()
                .is_some_and(|extension| extension.eq_ignore_ascii_case("xml"))
        })
        .collect();

    files.sort();

    for file in files {
        let Ok(text) = read_xml(&file) else {
            continue;
        };
        let Ok(document) = Document::parse(&text) else {
            continue;
        };

        if document.root_element().tag_name().name() != "midimap" {
            continue;
        }

        for node in document
            .descendants()
            .filter(|node| node.has_tag_name("map"))
        {
            let (Some(note), Some(instrument)) = (
                node.attribute("note")
                    .and_then(|note| note.parse::<u8>().ok()),
                node.attribute("instr"),
            ) else {
                continue;
            };

            if note <= 127 {
                maps.entry(instrument.to_owned()).or_default().push(note);
            }
        }

        break;
    }

    maps
}

pub(super) fn keys_of(name: &str, midimap: &BTreeMap<String, Vec<u8>>, index: usize) -> Vec<u8> {
    if let Some(keys) = midimap.get(name).filter(|keys| !keys.is_empty()) {
        let mut keys = keys.clone();

        keys.sort_unstable();
        keys.dedup();
        keys.truncate(8);

        return keys;
    }

    let lower = name.to_ascii_lowercase();
    let has = |word: &str| lower.contains(word);
    let gm = if has("kick") || has("bass drum") || has("bd") {
        36
    } else if has("rim") || has("stick") {
        37
    } else if has("snare") || has("sd") {
        38
    } else if has("clap") {
        39
    } else if (has("hat") || has("hh")) && has("open") {
        46
    } else if (has("hat") || has("hh")) && (has("pedal") || has("foot")) {
        44
    } else if has("hat") || has("hh") {
        42
    } else if has("floor") {
        41
    } else if has("tom") {
        tom_key(&lower)
    } else if has("bell") && has("ride") {
        53
    } else if has("ride") {
        51
    } else if has("china") {
        52
    } else if has("splash") {
        55
    } else if has("crash") {
        if lower.contains('2') {
            57
        } else {
            49
        }
    } else if has("cowbell") {
        56
    } else if has("tambourine") {
        54
    } else {
        (60 + index).min(127) as u8
    };

    vec![gm]
}

fn tom_key(lower: &str) -> u8 {
    if lower.contains("high") || lower.contains("hi ") || lower.contains('1') {
        50
    } else if lower.contains('2') || lower.contains("mid") {
        47
    } else if lower.contains('3') || lower.contains("low") {
        45
    } else {
        43
    }
}

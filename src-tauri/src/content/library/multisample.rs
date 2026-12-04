use std::collections::BTreeMap;

use roxmltree::{Document, Node};

use super::converted::ConvertedInstrument;
use super::library_path::resolve;
use super::sfz_text::SfzLine;

type Zone = ((u8, u8), (u8, u8));

pub const MAX_MULTISAMPLE_BYTES: usize = 4 * 1024 * 1024;

pub fn convert(
    folder: &str,
    fallback_name: &str,
    text: &str,
) -> Result<ConvertedInstrument, String> {
    if text.len() > MAX_MULTISAMPLE_BYTES {
        return Err("multisample.xml is larger than 4 MiB".into());
    }

    let document =
        Document::parse(text).map_err(|error| format!("not a Bitwig multisample: {error}"))?;
    let root = document.root_element();

    if !root.has_tag_name("multisample") {
        return Err("not a Bitwig multisample (no <multisample> element)".into());
    }

    let mut instrument = ConvertedInstrument {
        name: root
            .attribute("name")
            .filter(|name| !name.trim().is_empty())
            .unwrap_or(fallback_name)
            .to_owned(),
        ..Default::default()
    };

    for field in ["category", "creator"] {
        if let Some(value) = child(root, field)
            .and_then(|node| node.text())
            .map(str::trim)
            .filter(|value| !value.is_empty())
        {
            instrument.words.push(value.to_owned());
        }
    }

    if let Some(keywords) = child(root, "keywords") {
        instrument.words.extend(
            keywords
                .children()
                .filter(|node| node.has_tag_name("keyword"))
                .filter_map(|node| node.text())
                .map(|text| text.trim().to_owned()),
        );
    }

    let layers: Vec<Node> = root
        .children()
        .filter(|node| node.has_tag_name("layer"))
        .collect();
    let mut out = String::new();

    if layers.is_empty() {
        write_layer(&mut instrument, &mut out, folder, None, root);
    } else {
        for layer in layers {
            write_layer(
                &mut instrument,
                &mut out,
                folder,
                layer.attribute("name"),
                layer,
            );
        }
    }

    if instrument.samples.is_empty() {
        return Err("the multisample plays no samples".into());
    }

    instrument.sfz = out;

    Ok(instrument)
}

fn write_layer(
    instrument: &mut ConvertedInstrument,
    out: &mut String,
    folder: &str,
    name: Option<&str>,
    parent: Node,
) {
    let samples: Vec<Node> = parent
        .children()
        .filter(|node| node.has_tag_name("sample"))
        .collect();
    let mut group = SfzLine::new("group");

    if let Some(name) = name {
        group.set("group_label", name.replace([' ', '\t', '='], "_"));
    }

    group.write(out);

    let zone = |sample: &Node| {
        (
            range(child(*sample, "key"), 0, 127),
            range(child(*sample, "velocity"), 1, 127),
        )
    };
    let mut turns: BTreeMap<Zone, u32> = BTreeMap::new();

    for sample in samples.iter().filter(|sample| round_robin(sample)) {
        *turns.entry(zone(sample)).or_default() += 1;
    }

    let mut taken: BTreeMap<Zone, u32> = BTreeMap::new();

    for sample in samples {
        let Some(file) = sample.attribute("file") else {
            note(instrument, "a zone without a file was skipped");
            continue;
        };
        let path = match resolve(folder, file) {
            Ok(path) => path,
            Err(error) => {
                note(instrument, &format!("a zone was skipped: {error}"));
                continue;
            }
        };
        let key = child(sample, "key");
        let ((low, high), (low_velocity, high_velocity)) = zone(&sample);
        let root = number(key, "root").map_or(60, |root| root.clamp(0.0, 127.0) as u8);
        let mut line = SfzLine::new("region");

        line.set("pitch_keycenter", root)
            .set("lokey", low)
            .set("hikey", high)
            .set("lovel", low_velocity)
            .set("hivel", high_velocity);

        let tune = number(Some(sample), "tune").unwrap_or(0.0) + number(key, "tune").unwrap_or(0.0);

        if tune != 0.0 {
            let semitones = tune.trunc();

            line.set("transpose", semitones as i32)
                .set("tune", ((tune - semitones) * 100.0).round() as i32);
        }

        if let Some(track) = number(key, "track").filter(|track| (track - 1.0).abs() > 0.000_1) {
            line.number("pitch_keytrack", (track * 100.0).clamp(0.0, 1200.0));
        }

        if let Some(gain) = number(Some(sample), "gain").filter(|gain| *gain != 0.0) {
            line.number("volume", gain.clamp(-144.0, 24.0));
        }

        if let Some(start) = number(Some(sample), "sample-start").filter(|start| *start > 0.0) {
            line.set("offset", start.round() as u64);
        }

        if let Some(stop) = number(Some(sample), "sample-stop").filter(|stop| *stop > 0.0) {
            line.set("end", stop.round() as u64);
        }

        if sample
            .attribute("reverse")
            .is_some_and(|value| value.eq_ignore_ascii_case("true"))
        {
            line.set("direction", "reverse");
        }

        loop_of(instrument, &mut line, child(sample, "loop"));

        if round_robin(&sample) {
            let count = turns.get(&zone(&sample)).copied().unwrap_or(1);
            let position = taken.entry(zone(&sample)).or_default();

            *position += 1;

            if count > 1 {
                line.set("seq_length", count).set("seq_position", *position);
            }
        }

        instrument.samples.insert(path.clone());
        line.sample(&path);
        line.write(out);
    }
}

fn loop_of(instrument: &mut ConvertedInstrument, line: &mut SfzLine, node: Option<Node>) {
    let Some(node) = node else {
        return;
    };
    let mode = node.attribute("mode").unwrap_or("off").to_ascii_lowercase();

    if mode == "off" {
        line.set("loop_mode", "no_loop");

        return;
    }

    line.set("loop_mode", "loop_continuous");

    if let (Some(start), Some(stop)) = (number(Some(node), "start"), number(Some(node), "stop")) {
        line.set("loop_start", start.max(0.0).round() as u64)
            .set("loop_end", stop.max(0.0).round() as u64);
    }

    if mode == "ping-pong" {
        note(instrument, "ping-pong loops play forwards");
    }

    if number(Some(node), "fade").is_some_and(|fade| fade > 0.0) {
        note(instrument, "loop crossfades are not converted");
    }
}

fn round_robin(sample: &Node) -> bool {
    sample
        .attribute("zone-logic")
        .is_some_and(|logic| logic.eq_ignore_ascii_case("round-robin"))
}

fn range(node: Option<Node>, low: u8, high: u8) -> (u8, u8) {
    let bound = |name: &str, fallback: u8| {
        number(node, name).map_or(fallback, |value| value.clamp(0.0, 127.0) as u8)
    };
    let (from, to) = (bound("low", low), bound("high", high));

    (from.min(to).max(low), to.max(from).max(low))
}

fn number(node: Option<Node>, name: &str) -> Option<f64> {
    node?
        .attribute(name)?
        .trim()
        .parse::<f64>()
        .ok()
        .filter(|value| value.is_finite())
}

fn child<'a, 'input>(node: Node<'a, 'input>, name: &str) -> Option<Node<'a, 'input>> {
    node.children().find(|child| child.has_tag_name(name))
}

fn note(instrument: &mut ConvertedInstrument, text: &str) {
    if !instrument.notes.iter().any(|note| note == text) {
        instrument.notes.push(text.to_owned());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const XML: &str = r#"<?xml version="1.0" encoding="UTF-8"?>
<multisample name="Felt Piano">
  <generator>Bitwig Studio</generator>
  <category>Piano</category>
  <keywords><keyword>soft</keyword></keywords>
  <layer name="Main">
    <sample file="C3 a.wav" gain="-3.00" sample-start="10.000" sample-stop="48000.000" zone-logic="round-robin">
      <key root="60" low="58" high="62" track="1.0"/>
      <velocity low="1" high="127"/>
      <loop mode="sustain" start="100.000" stop="40000.000" fade="0.10"/>
    </sample>
    <sample file="C3 b.wav" zone-logic="round-robin">
      <key root="60" low="58" high="62"/>
      <velocity low="1" high="127"/>
    </sample>
    <sample file="../escape.wav"><key root="62"/></sample>
  </layer>
</multisample>"#;

    #[test]
    fn zones_round_robins_and_loops_convert() {
        let converted = convert("Felt", "Felt", XML).unwrap();

        assert_eq!(converted.name, "Felt Piano");
        assert_eq!(converted.words, vec!["Piano", "soft"]);
        assert!(converted.sfz.contains("<group> group_label=Main"));
        assert!(converted.sfz.contains("pitch_keycenter=60 lokey=58 hikey=62 lovel=1 hivel=127 volume=-3 offset=10 end=48000 loop_mode=loop_continuous loop_start=100 loop_end=40000 seq_length=2 seq_position=1 sample=Felt/C3 a.wav"));
        assert!(converted
            .sfz
            .contains("seq_length=2 seq_position=2 sample=Felt/C3 b.wav"));
        assert!(converted.samples.contains("escape.wav"));
        assert!(converted
            .notes
            .iter()
            .any(|note| note.contains("crossfades")));
        assert!(convert("", "x", "<other/>").is_err());
    }
}

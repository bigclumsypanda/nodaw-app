use super::converted::{articulation_of, ConvertedLayer};
use super::sfz_flatten::{tokenize, Token};
use super::sfz_text::sfz_key;

const MAX_LAYERS: usize = 16;

const SWITCH_OPCODES: [&str; 9] = [
    "sw_lokey",
    "sw_hikey",
    "sw_last",
    "sw_default",
    "sw_label",
    "sw_up",
    "sw_down",
    "sw_previous",
    "sw_vel",
];

#[derive(Debug, Default)]
pub struct KeyswitchSplit {
    pub base: String,
    pub layers: Vec<ConvertedLayer>,
    pub default: Option<String>,
    pub notes: Vec<String>,
}

struct Record {
    header: String,
    opcodes: Vec<(String, String)>,
}

impl Record {
    fn value(&self, name: &str) -> Option<&str> {
        self.opcodes
            .iter()
            .rev()
            .find(|(opcode, _)| opcode.eq_ignore_ascii_case(name))
            .map(|(_, value)| value.as_str())
    }

    fn write(&self, text: &mut String) {
        text.push('<');
        text.push_str(&self.header);
        text.push('>');

        for (name, value) in &self.opcodes {
            if SWITCH_OPCODES
                .iter()
                .any(|opcode| name.eq_ignore_ascii_case(opcode))
            {
                continue;
            }

            text.push_str(&format!(" {name}={value}"));
        }

        text.push('\n');
    }
}

#[derive(Clone, Default)]
struct Switch {
    key: Option<u8>,
    label: Option<String>,
}

impl Switch {
    fn read(record: &Record, parent: &Switch) -> Switch {
        Switch {
            key: record.value("sw_last").and_then(sfz_key).or(parent.key),
            label: record
                .value("sw_label")
                .map(|label| label.trim_matches('"').trim().to_owned())
                .filter(|label| !label.is_empty())
                .or_else(|| parent.label.clone()),
        }
    }
}

pub fn split(flat: &str) -> Result<Option<KeyswitchSplit>, String> {
    let records = records(flat)?;
    let switches = region_switches(&records);
    let keys = keys(&records, &switches);

    if keys.is_empty() {
        return Ok(None);
    }

    let default_key = records
        .iter()
        .rev()
        .find_map(|record| record.value("sw_default").and_then(sfz_key));
    let mut split = KeyswitchSplit::default();

    if keys.len() == 1 {
        split.base = layer_text(&records, &switches, keys[0].0);

        return Ok(Some(split));
    }

    for (key, label) in &keys {
        let named = articulation_of(std::slice::from_ref(label))
            .or_else(|| (Some(*key) == default_key && label.is_empty()).then_some("sustain"));
        let Some(name) = named else {
            split.notes.push(format!(
                "keyswitch {} ({}) names no playing technique NoDAW knows; it was left out",
                key,
                if label.is_empty() { "no label" } else { label }
            ));
            continue;
        };

        if split.layers.iter().any(|layer| layer.name == name) || split.layers.len() >= MAX_LAYERS {
            split.notes.push(format!(
                "keyswitch {key} ({label}) repeats `{name}` or passes {MAX_LAYERS} layers; it was left out"
            ));
            continue;
        }

        let text = layer_text(&records, &switches, *key);

        if Some(*key) == default_key || (default_key.is_none() && split.default.is_none()) {
            split.default = Some(name.to_owned());
            split.base = text.clone();
        }

        split.layers.push(ConvertedLayer {
            name: name.to_owned(),
            sfz: text,
        });
    }

    let Some(first) = split.layers.first() else {
        split.base = layer_text(&records, &switches, keys[0].0);

        return Ok(Some(split));
    };

    if split.default.is_none() {
        split.default = Some(first.name.clone());
        split.base = first.sfz.clone();
    }

    Ok(Some(split))
}

fn records(flat: &str) -> Result<Vec<Record>, String> {
    let mut records: Vec<Record> = Vec::new();

    for token in tokenize(flat)? {
        match token {
            Token::Header(header) => records.push(Record {
                header,
                opcodes: Vec::new(),
            }),
            Token::Opcode(name, value) => {
                if let Some(record) = records.last_mut() {
                    record.opcodes.push((name, value));
                }
            }
        }
    }

    Ok(records)
}

fn region_switches(records: &[Record]) -> Vec<Option<Switch>> {
    let mut global = Switch::default();
    let mut master = Switch::default();
    let mut group = Switch::default();

    records
        .iter()
        .map(|record| match record.header.as_str() {
            "global" => {
                global = Switch::read(record, &Switch::default());
                master = global.clone();
                group = global.clone();
                None
            }
            "master" => {
                master = Switch::read(record, &global);
                group = master.clone();
                None
            }
            "group" => {
                group = Switch::read(record, &master);
                None
            }
            "region" => Some(Switch::read(record, &group)),
            _ => None,
        })
        .collect()
}

fn keys(records: &[Record], switches: &[Option<Switch>]) -> Vec<(u8, String)> {
    let mut keys: Vec<(u8, String)> = Vec::new();

    for (record, switch) in records.iter().zip(switches) {
        let Some(Switch {
            key: Some(key),
            label,
        }) = switch
        else {
            continue;
        };

        if record.header != "region" {
            continue;
        }

        let label = label.clone().unwrap_or_default();

        match keys.iter_mut().find(|(known, _)| known == key) {
            Some((_, known)) if known.is_empty() => *known = label,
            Some(_) => {}
            None => keys.push((*key, label)),
        }
    }

    keys
}

fn layer_text(records: &[Record], switches: &[Option<Switch>], key: u8) -> String {
    let mut text = String::new();

    for (record, switch) in records.iter().zip(switches) {
        let other = switch
            .as_ref()
            .and_then(|switch| switch.key)
            .is_some_and(|own| own != key);

        if !other {
            record.write(&mut text);
        }
    }

    text
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keyswitches_become_named_layers_without_switching() {
        let flat = "<control>\n<global> sw_lokey=24 sw_hikey=25 sw_default=24 ampeg_release=0.3\n<group> sw_last=24 sw_label=Sustain\n<region> key=40 sample=sus.wav\n<group> sw_last=25 sw_label=Palm Mute\n<region> key=40 sample=pm.wav\n<group>\n<region> key=30 sample=noise.wav\n";
        let split = split(flat).unwrap().unwrap();
        let names: Vec<&str> = split
            .layers
            .iter()
            .map(|layer| layer.name.as_str())
            .collect();

        assert_eq!(names, vec!["sustain", "palm-mute"]);
        assert_eq!(split.default.as_deref(), Some("sustain"));
        assert_eq!(
            split.layers[1].sfz,
            "<control>\n<global> ampeg_release=0.3\n<group>\n<group>\n<region> key=40 sample=pm.wav\n<group>\n<region> key=30 sample=noise.wav\n"
        );
        assert_eq!(split.base, split.layers[0].sfz);
        assert!(!split.base.contains("sw_"));
    }

    #[test]
    fn an_unnamed_keyswitch_is_left_out_and_one_keyswitch_plays_unswitched() {
        let flat = "<group> sw_last=24 sw_label=Staccato\n<region> sample=a.wav\n<group> sw_last=26 sw_label=FX 3\n<region> sample=b.wav\n<group> sw_last=25 sw_label=Long\n<region> sample=c.wav\n";
        let split = split(flat).unwrap().unwrap();
        let names: Vec<&str> = split
            .layers
            .iter()
            .map(|layer| layer.name.as_str())
            .collect();

        assert_eq!(names, vec!["staccato", "sustain"]);
        assert_eq!(split.default.as_deref(), Some("staccato"));
        assert!(split.notes[0].contains("FX 3"));

        let single = super::split("<region> sw_last=c1 sample=a.wav\n")
            .unwrap()
            .unwrap();

        assert!(single.layers.is_empty());
        assert_eq!(single.base, "<region> sample=a.wav\n");
        assert!(super::split("<region> sample=a.wav\n").unwrap().is_none());
    }
}

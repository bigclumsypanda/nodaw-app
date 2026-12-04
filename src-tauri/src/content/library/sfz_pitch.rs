use super::sfz_flatten::{tokenize, Token};

pub fn written_pitch(flat: &str) -> Result<(String, Option<i32>), String> {
    let records = records(flat)?;
    let Some(transpose) = shared_transpose(&records) else {
        return Ok((flat.to_owned(), None));
    };
    let first_region = records.iter().position(|(header, _)| header == "region");
    let first_control = records.iter().position(|(header, _)| header == "control");
    let mut text = String::new();
    let mut notes = 0;

    if first_control.is_none() || first_control > first_region {
        text.push_str(&format!("<control> note_offset={transpose}\n"));
    }

    for (header, opcodes) in &records {
        text.push('<');
        text.push_str(header);
        text.push('>');

        if header == "control" {
            notes = opcodes
                .iter()
                .rev()
                .find(|(name, _)| name.eq_ignore_ascii_case("note_offset"))
                .and_then(|(_, value)| value.parse::<i32>().ok())
                .unwrap_or(notes);
            text.push_str(&format!(" note_offset={}", notes + transpose));
        }

        for (name, value) in opcodes {
            if header == "control" && name.eq_ignore_ascii_case("note_offset") {
                continue;
            }

            text.push_str(&format!(" {name}={value}"));
        }

        text.push('\n');
    }

    Ok((text, Some(transpose)))
}

type Record = (String, Vec<(String, String)>);

fn records(flat: &str) -> Result<Vec<Record>, String> {
    let mut records: Vec<Record> = Vec::new();

    for token in tokenize(flat)? {
        match token {
            Token::Header(header) => records.push((header, Vec::new())),
            Token::Opcode(name, value) => {
                if let Some((_, opcodes)) = records.last_mut() {
                    opcodes.push((name, value));
                }
            }
        }
    }

    Ok(records)
}

fn shared_transpose(records: &[Record]) -> Option<i32> {
    let read = |opcodes: &[(String, String)], parent: i32| {
        opcodes
            .iter()
            .rev()
            .find(|(name, _)| name.eq_ignore_ascii_case("transpose"))
            .and_then(|(_, value)| value.parse::<i32>().ok())
            .unwrap_or(parent)
    };
    let (mut global, mut master, mut group) = (0, 0, 0);
    let mut shared: Option<i32> = None;

    for (header, opcodes) in records {
        match header.as_str() {
            "global" => {
                global = read(opcodes, 0);
                (master, group) = (global, global);
            }
            "master" => {
                master = read(opcodes, global);
                group = master;
            }
            "group" => group = read(opcodes, master),
            "region" => {
                let plays_a_file = opcodes.iter().any(|(name, value)| {
                    name.eq_ignore_ascii_case("sample") && !value.starts_with('*')
                });

                if !plays_a_file {
                    continue;
                }

                let transpose = read(opcodes, group);

                if shared.is_some_and(|known| known != transpose) {
                    return None;
                }

                shared = Some(transpose);
            }
            _ => {}
        }
    }

    shared.filter(|transpose| *transpose != 0 && transpose.abs() <= 48)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::content::library::metadata::{playable_range, regions};

    #[test]
    fn a_shared_transposition_plays_at_written_pitch() {
        let flat = "<global> transpose=-12\n<region> lokey=48 hikey=72 sample=bass.wav\n";
        let (text, transpose) = written_pitch(flat).unwrap();

        assert_eq!(transpose, Some(-12));
        assert_eq!(
            text,
            "<control> note_offset=-12\n<global> transpose=-12\n<region> lokey=48 hikey=72 sample=bass.wav\n"
        );
        assert_eq!(playable_range(&regions(&text)), Some([36, 60]));

        let offset =
            "<control> note_offset=2\n<group> transpose=12\n<region> key=60 sample=a.wav\n";

        assert!(written_pitch(offset)
            .unwrap()
            .0
            .starts_with("<control> note_offset=14\n"));

        let mixed = "<region> transpose=12 sample=a.wav\n<region> sample=b.wav\n";

        assert_eq!(written_pitch(mixed).unwrap(), (mixed.to_owned(), None));
    }
}

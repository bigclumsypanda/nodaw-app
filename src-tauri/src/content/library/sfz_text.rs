// Sample paths go last (sfizz reads a path with spaces to the end of the line); plain numbers keep the pack hash stable.

use std::fmt::Write as _;

pub struct SfzLine {
    header: &'static str,
    opcodes: Vec<(String, String)>,
    sample: Option<String>,
}

impl SfzLine {
    pub fn new(header: &'static str) -> Self {
        Self {
            header,
            opcodes: Vec::new(),
            sample: None,
        }
    }

    pub fn set(&mut self, opcode: &str, value: impl ToString) -> &mut Self {
        self.opcodes.push((opcode.to_owned(), value.to_string()));
        self
    }

    pub fn number(&mut self, opcode: &str, value: f64) -> &mut Self {
        self.set(opcode, format_number(value))
    }

    pub fn sample(&mut self, path: &str) -> &mut Self {
        self.sample = Some(path.to_owned());
        self
    }

    pub fn write(&self, out: &mut String) {
        out.push('<');
        out.push_str(self.header);
        out.push('>');

        for (opcode, value) in &self.opcodes {
            let _ = write!(out, " {opcode}={value}");
        }

        if let Some(sample) = &self.sample {
            let _ = write!(out, " sample={sample}");
        }

        out.push('\n');
    }
}

pub fn format_number(value: f64) -> String {
    let rounded = (value * 1000.0).round() / 1000.0;
    let text = format!("{rounded:.3}");
    let text = text.trim_end_matches('0').trim_end_matches('.');

    if text == "-0" {
        "0".into()
    } else {
        text.into()
    }
}

pub fn gain_db(linear: f64) -> f64 {
    if linear <= 0.000_001 {
        -144.0
    } else {
        (20.0 * linear.log10()).clamp(-144.0, 24.0)
    }
}

// SFZ note names use C4 = 60 (sfizz), an octave above `midi_note`'s C3 = 60 (JUCE-based players).
pub fn sfz_key(raw: &str) -> Option<u8> {
    raw.trim()
        .parse::<u8>()
        .ok()
        .filter(|note| *note <= 127)
        .or_else(|| midi_note(raw)?.checked_sub(12))
}

pub fn midi_note(raw: &str) -> Option<u8> {
    let raw = raw.trim();

    if let Ok(number) = raw.parse::<i32>() {
        return u8::try_from(number).ok().filter(|note| *note <= 127);
    }

    let mut chars = raw.chars();
    let letter = chars.next()?.to_ascii_uppercase();
    let base: i32 = match letter {
        'C' => 0,
        'D' => 2,
        'E' => 4,
        'F' => 5,
        'G' => 7,
        'A' => 9,
        'B' => 11,
        _ => return None,
    };
    let rest: String = chars.collect();
    let (accidental, octave) = if let Some(octave) = rest.strip_prefix('#') {
        (1, octave)
    } else if let Some(octave) = rest.strip_prefix('b') {
        (-1, octave)
    } else {
        (0, rest.as_str())
    };
    let octave: i32 = octave.parse().ok()?;
    let note = (octave + 2) * 12 + base + accidental;

    u8::try_from(note).ok().filter(|note| *note <= 127)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn notes_numbers_and_lines_read_as_sfizz_expects() {
        assert_eq!(midi_note("60"), Some(60));
        assert_eq!(midi_note("C3"), Some(60));
        assert_eq!(midi_note("F#2"), Some(54));
        assert_eq!(midi_note("Bb-1"), Some(22));
        assert_eq!(midi_note("H3"), None);
        assert_eq!(sfz_key("c4"), Some(60));
        assert_eq!(sfz_key("36"), Some(36));
        assert_eq!(format_number(-3.0), "-3");
        assert_eq!(format_number(0.12345), "0.123");

        let mut line = SfzLine::new("region");
        let mut out = String::new();

        line.set("lokey", 60)
            .number("volume", -6.0206)
            .sample("Samples/C 4.wav");
        line.write(&mut out);
        assert_eq!(
            out,
            "<region> lokey=60 volume=-6.021 sample=Samples/C 4.wav\n"
        );
    }
}

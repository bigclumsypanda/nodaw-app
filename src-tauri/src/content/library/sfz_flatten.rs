use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

use super::library_path::{folder_of, resolve};
use super::metadata::KeyOffset;
use super::sfz_text::sfz_key;

const MAX_INCLUDE_DEPTH: usize = 8;
const MAX_READ_BYTES: usize = 16 * 1024 * 1024;
pub const MAX_FLAT_BYTES: usize = 4 * 1024 * 1024;
const MAX_EXPANSIONS: usize = 16;
const MAX_EXPANDED_LINE: usize = 64 * 1024;

#[derive(Debug, Default)]
pub struct FlatSfz {
    pub text: String,
    pub samples: BTreeSet<String>,
    pub labels: Vec<String>,
    pub keyswitches: Vec<(u8, String)>,
    pub default_keyswitch: Option<u8>,
    pub controls: Vec<(u8, String)>,
    pub notes: Vec<String>,
}

pub fn flatten(root: &Path, entry: &str) -> Result<FlatSfz, String> {
    let mut reader = Reader {
        root,
        entry_folder: folder_of(entry).to_owned(),
        definitions: BTreeMap::new(),
        read: 0,
        written: 0,
        lines: Vec::new(),
        notes: Vec::new(),
    };

    reader.read(entry, 0)?;

    let tokens = tokenize(&reader.lines.join("\n"))?;
    let mut flat = write(&tokens, folder_of(entry))?;

    flat.notes.splice(0..0, reader.notes);

    Ok(flat)
}

struct Reader<'a> {
    root: &'a Path,
    entry_folder: String,
    definitions: BTreeMap<String, String>,
    read: usize,
    written: usize,
    lines: Vec<String>,
    notes: Vec<String>,
}

impl Reader<'_> {
    fn read(&mut self, file: &str, depth: usize) -> Result<(), String> {
        if depth > MAX_INCLUDE_DEPTH {
            return Err(format!(
                "`{file}`: includes nest deeper than {MAX_INCLUDE_DEPTH}"
            ));
        }

        let path = self.root.join(file);
        let metadata = std::fs::metadata(&path).map_err(|_| format!("`{file}` is missing"))?;

        self.read += metadata.len() as usize;

        if !metadata.is_file() || self.read > MAX_READ_BYTES {
            return Err(format!(
                "`{file}` is not a readable SFZ (or the include chain is larger than 16 MiB)"
            ));
        }

        let bytes =
            std::fs::read(&path).map_err(|error| format!("cannot read `{file}`: {error}"))?;
        let (decoded, encoding) = super::text_encoding::decode(&bytes);
        let text = strip_comments(&decoded.replace("\r\n", "\n"));

        if let Some(encoding) = encoding {
            self.notes.push(format!("`{file}` was read as {encoding}"));
        }

        for line in text.lines() {
            self.line(line, file, depth)?;
        }

        Ok(())
    }

    fn line(&mut self, line: &str, file: &str, depth: usize) -> Result<(), String> {
        let mut rest = line;

        while let Some(at) = rest.find('#') {
            let directive = &rest[at + 1..];
            let (is_define, after) = if let Some(after) = directive.strip_prefix("define") {
                (true, after)
            } else if let Some(after) = directive.strip_prefix("include") {
                (false, after)
            } else {
                break;
            };

            self.emit(&rest[..at], file)?;

            let after = after.trim_start();

            if is_define {
                let body = after
                    .strip_prefix('$')
                    .ok_or_else(|| format!("`{file}`: expected $name after #define"))?;
                let name_end = body
                    .find(|c: char| !(c.is_ascii_alphanumeric() || c == '_'))
                    .unwrap_or(body.len());
                let name = &body[..name_end];
                let value_start = body[name_end..].trim_start();
                let value_end = value_start.find([' ', '\t']).unwrap_or(value_start.len());

                self.definitions
                    .insert(name.to_owned(), value_start[..value_end].to_owned());
                rest = &value_start[value_end..];
            } else {
                let quoted = after
                    .strip_prefix('"')
                    .ok_or_else(|| format!("`{file}`: expected \"file\" after #include"))?;
                let end = quoted
                    .find('"')
                    .ok_or_else(|| format!("`{file}`: unterminated #include"))?;
                let reference = self.expand(&quoted[..end], file)?;
                let included = resolve(&self.entry_folder, &reference)?;

                self.read(&included, depth + 1)?;
                rest = &quoted[end + 1..];
            }
        }

        self.emit(rest, file)
    }

    fn emit(&mut self, text: &str, file: &str) -> Result<(), String> {
        if !text.trim().is_empty() {
            let expanded = self.expand(text, file)?;

            self.written += expanded.len();

            if self.written > MAX_FLAT_BYTES {
                return Err(format!("`{file}`: the SFZ expands to more than 4 MiB"));
            }

            self.lines.push(expanded.replace('\\', "/"));
        }

        Ok(())
    }

    fn expand(&self, text: &str, file: &str) -> Result<String, String> {
        let mut current = text.to_owned();

        for _ in 0..MAX_EXPANSIONS {
            if !current.contains('$') {
                return Ok(current);
            }

            let mut out = String::with_capacity(current.len());
            let mut chars = current.chars().peekable();

            while let Some(c) = chars.next() {
                if c != '$' {
                    out.push(c);
                    continue;
                }

                let mut name = String::new();

                while let Some(next) = chars.peek().copied() {
                    if !(next.is_ascii_alphanumeric() || next == '_')
                        || self.definitions.contains_key(&name)
                    {
                        break;
                    }

                    name.push(next);
                    chars.next();
                }

                let value = self
                    .definitions
                    .get(&name)
                    .ok_or_else(|| format!("`{file}`: ${name} is not defined"))?;

                out.push_str(value);

                if out.len() > MAX_EXPANDED_LINE {
                    return Err(format!("`{file}`: a line expands to more than 64 KiB"));
                }
            }

            current = out;
        }

        Err(format!("`{file}`: definitions expand without end"))
    }
}

fn strip_comments(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;

    loop {
        let block = rest.find("/*");
        let line = rest.find("//");

        match (block, line) {
            (Some(b), l) if l.is_none_or(|l| b < l) => {
                out.push_str(&rest[..b]);
                rest = rest[b + 2..]
                    .find("*/")
                    .map_or("", |end| &rest[b + 2 + end + 2..]);
            }
            (_, Some(l)) => {
                out.push_str(&rest[..l]);
                rest = rest[l..].find('\n').map_or("", |end| &rest[l + end..]);
            }
            _ => {
                out.push_str(rest);
                return out;
            }
        }
    }
}

#[derive(Debug, PartialEq)]
pub(super) enum Token {
    Header(String),
    Opcode(String, String),
}

pub(super) fn tokenize(text: &str) -> Result<Vec<Token>, String> {
    let mut tokens = Vec::new();

    for line in text.lines() {
        let bytes = line.as_bytes();
        let mut index = 0;

        while index < bytes.len() {
            if bytes[index].is_ascii_whitespace() {
                index += 1;
                continue;
            }

            if bytes[index] == b'<' {
                let end = line[index..]
                    .find('>')
                    .map_or(line.len(), |end| index + end);

                tokens.push(Token::Header(
                    line[index + 1..end].trim().to_ascii_lowercase(),
                ));
                index = end + 1;
                continue;
            }

            let Some(equals) = line[index..].find('=').map(|at| index + at) else {
                break;
            };
            let name = line[index..equals].trim().to_owned();

            // sfizz reads opcode names of ASCII letters, digits and `_` only; anything else changes the text's meaning.
            if name.is_empty()
                || !name
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || byte == b'_')
            {
                return Err(format!(
                    "the SFZ has an unreadable opcode `{}`",
                    name.chars().take(40).collect::<String>()
                ));
            }
            let value_start = equals + 1;
            let value_end = next_boundary(line, value_start);

            tokens.push(Token::Opcode(
                name,
                line[value_start..value_end].trim().to_owned(),
            ));
            index = value_end;
        }
    }

    Ok(tokens)
}

fn next_boundary(line: &str, from: usize) -> usize {
    let bytes = line.as_bytes();
    let mut index = from;

    while index < bytes.len() {
        if bytes[index] == b'<' {
            return index;
        }

        if bytes[index].is_ascii_whitespace() {
            let rest = line[index..].trim_start();
            let name_end = rest
                .find(|c: char| !(c.is_ascii_alphanumeric() || c == '_'))
                .unwrap_or(rest.len());

            if name_end > 0 && rest[name_end..].starts_with('=') {
                return index;
            }
        }

        index += 1;
    }

    bytes.len()
}

type OpenLine = (String, Vec<(String, String)>, Option<String>);

fn write(tokens: &[Token], base: &str) -> Result<FlatSfz, String> {
    let mut flat = FlatSfz::default();
    let mut default_path = String::new();
    let mut line: Option<OpenLine> = None;
    let mut orphans: Vec<(String, String)> = Vec::new();

    let mut offset = KeyOffset::default();
    let finish = |flat: &mut FlatSfz, line: Option<OpenLine>, offset: &mut KeyOffset| {
        let Some((header, opcodes, sample)) = line else {
            return;
        };
        let mut text = format!("<{header}>");

        for (name, value) in &opcodes {
            text.push_str(&format!(" {name}={value}"));
        }

        if let Some(sample) = sample {
            text.push_str(&format!(" sample={sample}"));
        }

        flat.text.push_str(&text);
        flat.text.push('\n');

        if header == "control" {
            let pairs: Vec<String> = opcodes
                .iter()
                .map(|(name, value)| format!("{name}={value}"))
                .collect();

            offset.read(&pairs.join(" "));
        }

        keyswitch(flat, &opcodes, offset.semitones());
    };

    for token in tokens {
        match token {
            Token::Header(header) => {
                finish(&mut flat, line.take(), &mut offset);

                if header == "control" {
                    default_path.clear();
                }

                line = Some((header.clone(), std::mem::take(&mut orphans), None));
            }
            Token::Opcode(name, value) => {
                let lower = name.to_ascii_lowercase();

                if lower == "default_path" {
                    default_path = value.trim_matches('"').to_owned();
                    continue;
                }

                let Some((_, opcodes, sample)) = line.as_mut() else {
                    orphans.push((name.clone(), value.clone()));
                    continue;
                };

                if lower == "sample" {
                    let value = value.trim_matches('"');

                    if value.contains('¥') && !flat.notes.iter().any(|note| note.contains('¥')) {
                        flat.notes
                            .push("`¥` in sample paths was read as a folder separator".into());
                    }

                    if value.starts_with('*') {
                        *sample = Some(value.to_owned());
                    } else {
                        let joined = if default_path.is_empty() {
                            value.to_owned()
                        } else {
                            format!("{}/{value}", default_path.trim_end_matches('/'))
                        };
                        let path = resolve(base, &joined)?;

                        flat.samples.insert(path.clone());
                        *sample = Some(path);
                    }

                    continue;
                }

                if lower.ends_with("_label") {
                    flat.labels.push(value.clone());
                }

                if let Some(cc) = lower
                    .strip_prefix("label_cc")
                    .and_then(|cc| cc.parse::<u8>().ok())
                {
                    let label = value.trim_matches('"').trim();

                    if cc < 128
                        && !label.is_empty()
                        && !flat.controls.iter().any(|(known, _)| *known == cc)
                    {
                        flat.controls.push((cc, label.to_owned()));
                    }
                }

                opcodes.push((name.clone(), value.clone()));
            }
        }

        if flat.text.len() > MAX_FLAT_BYTES {
            return Err("the flattened SFZ is larger than 4 MiB".into());
        }
    }

    finish(&mut flat, line.take(), &mut offset);

    if flat.samples.is_empty() {
        return Err("the SFZ plays no samples".into());
    }

    Ok(flat)
}

fn keyswitch(flat: &mut FlatSfz, opcodes: &[(String, String)], offset: i32) {
    let moved = |key: u8| (i32::from(key) + offset).clamp(0, 127) as u8;
    let value = |opcode: &str| {
        opcodes
            .iter()
            .rev()
            .find(|(name, _)| name.eq_ignore_ascii_case(opcode))
            .map(|(_, value)| value.as_str())
    };

    if let Some(key) = value("sw_default").and_then(sfz_key) {
        flat.default_keyswitch = Some(moved(key));
    }

    let Some(key) = value("sw_last").and_then(sfz_key).map(moved) else {
        return;
    };
    let label = value("sw_label")
        .unwrap_or_default()
        .trim_matches('"')
        .trim();

    match flat.keyswitches.iter_mut().find(|(known, _)| *known == key) {
        Some((_, known)) if known.is_empty() => *known = label.to_owned(),
        Some(_) => {}
        None => flat.keyswitches.push((key, label.to_owned())),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn includes_defines_and_default_path_flatten_into_library_paths() {
        let root = tempfile::tempdir().unwrap();
        let programs = root.path().join("Programs");

        std::fs::create_dir_all(programs.join("inc")).unwrap();
        std::fs::write(
            programs.join("inc/map.sfzh"),
            "<region> key=$KEY sample=Piano C4.wav // note\n",
        )
        .unwrap();
        std::fs::write(
            programs.join("Piano.sfz"),
            "/* header */\n#define $KEY 60\n<control> default_path=../Samples/\n<global> ampeg_release=0.5 <group> group_label=Sustain pedal\n#include \"inc/map.sfzh\"\n<region> sample=*sine lokey=70 hikey=72\n",
        )
        .unwrap();

        let flat = flatten(root.path(), "Programs/Piano.sfz").unwrap();

        assert_eq!(
            flat.text,
            "<control>\n<global> ampeg_release=0.5\n<group> group_label=Sustain pedal\n<region> key=60 sample=Samples/Piano C4.wav\n<region> lokey=70 hikey=72 sample=*sine\n"
        );
        assert_eq!(
            flat.samples.iter().collect::<Vec<_>>(),
            vec!["Samples/Piano C4.wav"]
        );
        assert_eq!(flat.labels, vec!["Sustain pedal"]);

        std::fs::write(
            programs.join("Bad.sfz"),
            "<region> sample=../../../etc/x.wav\n",
        )
        .unwrap();
        assert!(flatten(root.path(), "Programs/Bad.sfz").is_err());
    }

    #[test]
    fn doubling_definitions_and_odd_opcode_names_are_refused() {
        let root = tempfile::tempdir().unwrap();
        let name = |level: u8| format!("P{}", (b'a' + level) as char);
        let mut doubling = format!("#define ${} xxxxxxxxxxxxxxxx\n", name(0));

        for level in 1..=20 {
            doubling.push_str(&format!(
                "#define ${} ${}${}\n",
                name(level),
                name(level - 1),
                name(level - 1)
            ));
        }

        doubling.push_str(&format!("<region> sample=${}.wav\n", name(20)));
        std::fs::write(root.path().join("bomb.sfz"), doubling).unwrap();
        std::fs::write(
            root.path().join("odd.sfz"),
            "<region> foo\tbar=1 sample=a.wav\n",
        )
        .unwrap();

        assert!(flatten(root.path(), "bomb.sfz")
            .unwrap_err()
            .contains("64 KiB"));
        assert!(flatten(root.path(), "odd.sfz")
            .unwrap_err()
            .contains("unreadable opcode"));
    }
}

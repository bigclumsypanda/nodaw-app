use std::collections::BTreeMap;
use std::path::Path;

const MAX_INCLUDE_DEPTH: usize = 8;

#[derive(Clone, Default)]
struct Scope {
    lokey: Option<u8>,
    hikey: Option<u8>,
    lovel: Option<u8>,
    hivel: Option<u8>,
    release: bool,
}

impl Scope {
    fn apply(&mut self, opcode: &str, value: &str) {
        match opcode {
            "key" => {
                self.lokey = note(value);
                self.hikey = note(value);
            }
            "lokey" => self.lokey = note(value),
            "hikey" => self.hikey = note(value),
            "lovel" => self.lovel = value.parse().ok(),
            "hivel" => self.hivel = value.parse().ok(),
            "trigger" => self.release = value.starts_with("release"),
            _ => {}
        }
    }
}

pub fn velocity_layers(sfz: &Path) -> BTreeMap<u8, Vec<(u8, u8)>> {
    let mut text = String::new();
    let mut defines = BTreeMap::new();

    flatten(
        sfz,
        sfz.parent().unwrap_or(Path::new(".")),
        0,
        &mut defines,
        &mut text,
    );

    let mut layers: BTreeMap<u8, Vec<(u8, u8)>> = BTreeMap::new();
    let mut scopes: BTreeMap<&str, Scope> = BTreeMap::new();
    let mut current = "region";
    let mut region: Option<Scope> = None;
    let close = |region: &mut Option<Scope>, layers: &mut BTreeMap<u8, Vec<(u8, u8)>>| {
        if let Some(scope) = region.take() {
            if scope.release {
                return;
            }

            let (Some(low), Some(high)) = (scope.lokey, scope.hikey) else {
                return;
            };

            for key in low.min(high)..=high.max(low) {
                let range = (scope.lovel.unwrap_or(1), scope.hivel.unwrap_or(127));
                let ranges = layers.entry(key).or_default();

                if !ranges.contains(&range) {
                    ranges.push(range);
                    ranges.sort_unstable();
                }
            }
        }
    };

    for token in tokens(&text) {
        match token {
            Token::Header(name) => {
                close(&mut region, &mut layers);

                let level = match name.as_str() {
                    "control" | "global" => "global",
                    "master" => "master",
                    "group" => "group",
                    "region" => "region",
                    _ => "other",
                };

                current = level;

                match level {
                    "global" => {
                        scopes.remove("master");
                        scopes.remove("group");
                    }
                    "master" => {
                        scopes.insert("master", scopes.get("global").cloned().unwrap_or_default());
                        scopes.remove("group");
                    }
                    "group" => {
                        let parent = scopes
                            .get("master")
                            .or_else(|| scopes.get("global"))
                            .cloned()
                            .unwrap_or_default();

                        scopes.insert("group", parent);
                    }
                    "region" => {
                        region = Some(
                            scopes
                                .get("group")
                                .or_else(|| scopes.get("master"))
                                .or_else(|| scopes.get("global"))
                                .cloned()
                                .unwrap_or_default(),
                        );
                    }
                    _ => {}
                }
            }
            Token::Opcode(opcode, value) => match current {
                "region" => {
                    if let Some(scope) = region.as_mut() {
                        scope.apply(&opcode, &value);
                    }
                }
                "global" | "master" | "group" => {
                    scopes.entry(current).or_default().apply(&opcode, &value)
                }
                _ => {}
            },
        }
    }

    close(&mut region, &mut layers);

    layers
}

enum Token {
    Header(String),
    Opcode(String, String),
}

fn tokens(text: &str) -> Vec<Token> {
    let mut tokens = Vec::new();

    for chunk in text.split('<') {
        let rest = match chunk.split_once('>') {
            Some((header, rest)) => {
                tokens.push(Token::Header(header.trim().to_owned()));

                rest
            }
            None => chunk,
        };
        let mut opcode: Option<(String, String)> = None;

        for word in rest.split_whitespace() {
            if let Some((name, value)) = word.split_once('=') {
                if let Some((name, value)) = opcode.take() {
                    tokens.push(Token::Opcode(name, value));
                }

                opcode = Some((name.to_owned(), value.to_owned()));
            } else if let Some((_, value)) = opcode.as_mut() {
                value.push(' ');
                value.push_str(word);
            }
        }

        if let Some((name, value)) = opcode {
            tokens.push(Token::Opcode(name, value));
        }
    }

    tokens
}

fn flatten(
    path: &Path,
    root: &Path,
    depth: usize,
    defines: &mut BTreeMap<String, String>,
    out: &mut String,
) {
    if depth > MAX_INCLUDE_DEPTH {
        return;
    }

    let Ok(bytes) = std::fs::read(path) else {
        return;
    };

    for raw in String::from_utf8_lossy(&bytes).lines() {
        let line = raw.split("//").next().unwrap_or("").trim();

        if let Some(rest) = line.strip_prefix("#define") {
            let mut parts = rest.split_whitespace();

            if let (Some(name), Some(value)) = (parts.next(), parts.next()) {
                defines.insert(name.to_owned(), value.to_owned());
            }

            continue;
        }

        if let Some(rest) = line.strip_prefix("#include") {
            let include = rest.trim().trim_matches('"');

            flatten(&root.join(include), root, depth + 1, defines, out);
            continue;
        }

        let mut expanded = line.to_owned();

        for (name, value) in defines.iter().rev() {
            expanded = expanded.replace(name.as_str(), value);
        }

        out.push_str(&expanded);
        out.push('\n');
    }
}

fn note(value: &str) -> Option<u8> {
    if let Ok(number) = value.parse::<i32>() {
        return u8::try_from(number.clamp(0, 127)).ok();
    }

    let lower = value.to_ascii_lowercase();
    let mut chars = lower.chars();
    let base = match chars.next()? {
        'c' => 0,
        'd' => 2,
        'e' => 4,
        'f' => 5,
        'g' => 7,
        'a' => 9,
        'b' => 11,
        _ => return None,
    };
    let rest: String = chars.collect();
    let (accidental, octave) = match rest.strip_prefix('#') {
        Some(octave) => (1, octave),
        None => match rest.strip_prefix('b') {
            Some(octave) if !octave.is_empty() => (-1, octave),
            _ => (0, rest.as_str()),
        },
    };
    let midi = (octave.parse::<i32>().ok()? + 1) * 12 + base + accidental;

    u8::try_from(midi.clamp(0, 127)).ok()
}

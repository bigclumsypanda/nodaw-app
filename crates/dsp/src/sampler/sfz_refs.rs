use std::collections::{BTreeMap, BTreeSet};
use std::path::{Component, Path, PathBuf};

pub const MAX_SCAN_BYTES: usize = 16 * 1024 * 1024;
const SFIZZ_GENERATORS: [&str; 6] = [
    "*sine",
    "*saw",
    "*square",
    "*triangle",
    "*noise",
    "*silence",
];
pub const MAX_SCAN_FILE_BYTES: usize = 4 * 1024 * 1024;
pub const MAX_SCAN_DEPTH: usize = 4;
pub const MAX_SCAN_FILES: usize = 256;
pub const MAX_SCAN_REFERENCES: usize = 8192;
pub const MAX_REFERENCE_BYTES: usize = 256;
pub const MAX_REFERENCE_DEPTH: usize = 4;
pub const MAX_REFERENCED_FILE_BYTES: u64 = 512 * 1024 * 1024;
const MAX_MACRO_PASSES: usize = 8;
pub const MAX_LIBRARY_REFERENCE_BYTES: usize = 512;
pub const MAX_LIBRARY_REFERENCE_DEPTH: usize = 12;

#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct SfzReferences {
    pub samples: Vec<String>,
    pub includes: Vec<String>,
}

pub fn scan_sfz_references(root: &Path, entry: &Path) -> Result<SfzReferences, String> {
    let mut state = ScanState::new(
        normalize_root(root)?,
        MAX_REFERENCE_BYTES,
        MAX_REFERENCE_DEPTH,
    );
    // Spell absolute entries like the canonical root: macOS /var is /private/var; Windows std's \\?\C:\ never starts with C:\.
    let entry = if entry.is_absolute() {
        dunce::canonicalize(entry)
            .map_err(|error| format!("cannot open `{}`: {error}", entry.display()))?
    } else {
        entry.to_path_buf()
    };
    let entry = lexical_join(&state.root, &entry)?;

    state.scan_file(&entry, 0)?;

    Ok(state.references)
}

pub fn scan_flat_sfz(root: &Path, text: &str) -> Result<SfzReferences, String> {
    if text.len() > MAX_SCAN_FILE_BYTES {
        return Err(format!(
            "the SFZ is larger than the {MAX_SCAN_FILE_BYTES}-byte scan cap"
        ));
    }

    let mut state = ScanState::new(
        normalize_root(root)?,
        MAX_LIBRARY_REFERENCE_BYTES,
        MAX_LIBRARY_REFERENCE_DEPTH,
    );

    for line in text.lines() {
        let trimmed = line.trim_start();

        if trimmed.starts_with('#') || find_opcode(trimmed, "default_path").is_some() {
            return Err("a generated library SFZ has no directives or default_path".into());
        }

        // sfizz reads a sample= value (spaces included) to the end of the line, so it must be the line's only and last opcode.
        let lower = trimmed.to_ascii_lowercase();
        let opcodes: Vec<usize> = lower
            .match_indices("sample=")
            .map(|(at, _)| at)
            .filter(|at| {
                lower[..*at]
                    .chars()
                    .last()
                    .is_none_or(|before| !(before.is_ascii_alphanumeric() || before == '_'))
            })
            .collect();
        let Some(&at) = opcodes.first() else {
            continue;
        };
        let value = trimmed[at + "sample=".len()..].trim();

        if opcodes.len() > 1 || has_later_opcode(value) {
            return Err("a generated library SFZ writes one sample per line, last".into());
        }

        if SFIZZ_GENERATORS.contains(&value) {
            continue;
        }

        let relative = state.resolve_reference(value, true)?;

        state.push_sample(relative)?;
    }

    Ok(state.references)
}

struct ScanState {
    root: PathBuf,
    defines: BTreeMap<String, String>,
    default_path: String,
    visited: BTreeSet<PathBuf>,
    bytes_read: usize,
    references: SfzReferences,
    max_reference_bytes: usize,
    max_reference_depth: usize,
}

impl ScanState {
    fn new(root: PathBuf, max_reference_bytes: usize, max_reference_depth: usize) -> Self {
        Self {
            root,
            defines: BTreeMap::new(),
            default_path: String::new(),
            visited: BTreeSet::new(),
            bytes_read: 0,
            references: SfzReferences::default(),
            max_reference_bytes,
            max_reference_depth,
        }
    }

    fn scan_file(&mut self, path: &Path, depth: usize) -> Result<(), String> {
        if depth > MAX_SCAN_DEPTH {
            return Err(format!(
                "SFZ include depth exceeds {MAX_SCAN_DEPTH} (`{}`)",
                path.display()
            ));
        }

        if self.visited.len() >= MAX_SCAN_FILES {
            return Err(format!("SFZ includes more than {MAX_SCAN_FILES} files"));
        }

        if !self.visited.insert(path.to_path_buf()) {
            return Ok(());
        }

        let text = self.read_file(path)?;

        for line in text.lines() {
            self.scan_line(line, depth)?;
        }

        Ok(())
    }

    fn read_file(&mut self, path: &Path) -> Result<String, String> {
        let metadata = std::fs::symlink_metadata(path)
            .map_err(|error| format!("cannot read SFZ `{}`: {error}", path.display()))?;

        if metadata.file_type().is_symlink() || !metadata.file_type().is_file() {
            return Err(format!("`{}` is not a regular file", path.display()));
        }

        if metadata.len() > MAX_SCAN_FILE_BYTES as u64 {
            return Err(format!(
                "`{}` is larger than the {MAX_SCAN_FILE_BYTES}-byte SFZ scan cap",
                path.display()
            ));
        }

        self.bytes_read += metadata.len() as usize;

        if self.bytes_read > MAX_SCAN_BYTES {
            return Err(format!(
                "SFZ include chain exceeds the {MAX_SCAN_BYTES}-byte scan cap"
            ));
        }

        std::fs::read(path)
            .map(|bytes| String::from_utf8_lossy(&bytes).into_owned())
            .map_err(|error| format!("cannot read SFZ `{}`: {error}", path.display()))
    }

    fn scan_line(&mut self, line: &str, depth: usize) -> Result<(), String> {
        let trimmed = line.trim();

        if let Some(rest) = trimmed.strip_prefix("#define") {
            let rest = rest.trim();
            let mut parts = rest.splitn(2, char::is_whitespace);

            if let (Some(name), Some(value)) = (parts.next(), parts.next()) {
                self.defines
                    .insert(name.to_owned(), value.trim().to_owned());
            }

            return Ok(());
        }

        if let Some(rest) = trimmed.strip_prefix("#include") {
            let raw = parse_value(rest.trim())?;
            let expanded = self.expand(&raw)?;
            let relative = self.resolve_reference_with(&expanded, false, false)?;
            let resolved = self.root.join(&relative);

            let canonical = dunce::canonicalize(&resolved).map_err(|error| {
                format!("cannot resolve include `{}`: {error}", resolved.display())
            })?;

            if !canonical.starts_with(&self.root) {
                return Err(format!("include `{expanded}` escapes the pack"));
            }

            self.references.includes.push(relative);
            self.scan_file(&canonical, depth + 1)?;

            return Ok(());
        }

        let Some(value) = find_opcode(trimmed, "default_path") else {
            if let Some(value) = find_opcode(trimmed, "sample") {
                let raw = parse_value(value)?;
                let expanded = self.expand(&raw)?;

                if SFIZZ_GENERATORS.contains(&expanded.as_str()) {
                    return Ok(());
                }

                let relative = self.resolve_reference(&expanded, true)?;

                self.push_sample(relative)?;
            }

            return Ok(());
        };

        let expanded = self.expand(parse_value(value)?.as_str())?;

        self.resolve_reference(&expanded, false)?;
        self.default_path = expanded;

        Ok(())
    }

    fn push_sample(&mut self, relative: String) -> Result<(), String> {
        if self.references.samples.len() >= MAX_SCAN_REFERENCES {
            return Err(format!(
                "SFZ references more than {MAX_SCAN_REFERENCES} samples"
            ));
        }

        if !self.references.samples.contains(&relative) {
            self.references.samples.push(relative);
        }

        Ok(())
    }

    fn resolve_reference(&self, value: &str, as_file: bool) -> Result<String, String> {
        self.resolve_reference_with(value, true, as_file)
    }

    fn resolve_reference_with(
        &self,
        value: &str,
        apply_default_path: bool,
        as_file: bool,
    ) -> Result<String, String> {
        if value.is_empty() || value.len() > self.max_reference_bytes {
            return Err(format!(
                "SFZ reference must be 1..{} bytes",
                self.max_reference_bytes
            ));
        }

        if value.contains('\0') || value.contains('\\') {
            return Err(format!(
                "SFZ reference `{value}` contains an unsupported character"
            ));
        }

        let joined = if !apply_default_path || self.default_path.is_empty() {
            value.to_owned()
        } else if Path::new(value).is_absolute() {
            return Err(format!("SFZ reference `{value}` must be relative"));
        } else {
            format!("{}/{}", self.default_path.trim_end_matches('/'), value)
        };

        if Path::new(&joined).is_absolute() {
            return Err(format!("SFZ reference `{value}` must be relative"));
        }

        let path = Path::new(&joined);
        let mut depth = 0usize;

        for component in path.components() {
            match component {
                Component::Normal(name) => {
                    if name.len() > 128 {
                        return Err(format!("SFZ reference `{value}` has an over-long segment"));
                    }

                    depth += 1;
                }
                Component::CurDir => {}
                _ => return Err(format!("SFZ reference `{value}` escapes the pack")),
            }
        }

        if depth == 0 || depth > self.max_reference_depth {
            return Err(format!(
                "SFZ reference `{value}` must be 1..{} levels deep",
                self.max_reference_depth
            ));
        }

        if as_file && joined.ends_with('/') {
            return Err(format!("SFZ reference `{value}` must name a file"));
        }

        Ok(joined)
    }

    fn expand(&self, value: &str) -> Result<String, String> {
        let mut current = value.to_owned();

        for _ in 0..MAX_MACRO_PASSES {
            let Some((name, start, end)) = find_macro(&current) else {
                return Ok(current);
            };
            let Some(replacement) = self.defines.get(&name) else {
                return Err(format!(
                    "SFZ reference `{value}` uses undefined macro {name}"
                ));
            };

            current.replace_range(start..end, replacement);
        }

        Err(format!(
            "SFZ reference `{value}` has a cyclic macro definition"
        ))
    }
}

fn has_later_opcode(value: &str) -> bool {
    value.char_indices().any(|(at, c)| {
        if !c.is_whitespace() {
            return false;
        }

        let rest = value[at..].trim_start();
        let name = rest
            .find(|c: char| !(c.is_ascii_alphanumeric() || c == '_'))
            .unwrap_or(rest.len());

        name > 0 && rest[name..].starts_with('=')
    }) || value.contains('<')
}

fn find_opcode<'a>(line: &'a str, opcode: &str) -> Option<&'a str> {
    let lower = line.to_ascii_lowercase();
    let needle = format!("{opcode}=");
    let mut search = 0usize;

    while let Some(index) = lower[search..].find(&needle) {
        let absolute = search + index;
        let before_ok = absolute == 0
            || lower.as_bytes()[absolute - 1].is_ascii_whitespace()
            || lower.as_bytes()[absolute - 1] == b'<'
            || lower.as_bytes()[absolute - 1] == b'|';

        if before_ok {
            return Some(line[absolute + needle.len()..].trim());
        }

        search = absolute + 1;
    }

    None
}

fn parse_value(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();

    if let Some(rest) = trimmed.strip_prefix('"') {
        let Some(end) = rest.find('"') else {
            return Err(format!("unterminated quoted SFZ value `{trimmed}`"));
        };

        return Ok(rest[..end].to_owned());
    }

    Ok(trimmed.split_whitespace().next().unwrap_or("").to_owned())
}

fn find_macro(value: &str) -> Option<(String, usize, usize)> {
    let bytes = value.as_bytes();
    let mut index = 0usize;

    while index < bytes.len() {
        if bytes[index] != b'$' {
            index += 1;

            continue;
        }

        let start = index;
        let mut end = index + 1;

        while end < bytes.len() && (bytes[end].is_ascii_alphanumeric() || bytes[end] == b'_') {
            end += 1;
        }

        if end == start + 1 {
            index += 1;

            continue;
        }

        return Some((value[start..end].to_owned(), start, end));
    }

    None
}

fn lexical_join(root: &Path, path: &Path) -> Result<PathBuf, String> {
    if path.is_absolute() {
        if path.starts_with(root) {
            return Ok(path.to_path_buf());
        }

        return Err(format!("SFZ `{}` is outside the pack", path.display()));
    }

    let joined = root.join(path);

    if joined.starts_with(root) {
        Ok(joined)
    } else {
        Err(format!("SFZ `{}` is outside the pack", path.display()))
    }
}

fn normalize_root(root: &Path) -> Result<PathBuf, String> {
    let canonical =
        dunce::canonicalize(root).map_err(|error| format!("cannot open the pack root: {error}"))?;

    if !canonical.is_dir() {
        return Err("the pack root is not a directory".into());
    }

    Ok(canonical)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pack_dir() -> PathBuf {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|duration| duration.as_nanos())
            .unwrap_or_default();
        let dir = std::env::temp_dir().join(format!("nodaw-sfz-scan-{nanos}"));

        std::fs::create_dir_all(dir.join("Samples")).expect("dirs");
        std::fs::create_dir_all(dir.join("Data")).expect("dirs");
        std::fs::write(dir.join("Samples/a.wav"), b"RIFF").expect("sample");

        dir
    }

    #[test]
    fn scans_samples_default_path_macros_and_includes() {
        let dir = pack_dir();

        std::fs::write(
            dir.join("Data/tune.txt"),
            "<region> sample=rel1.$EXT\n#define $EXT flac\n",
        )
        .expect("include");
        std::fs::write(
            dir.join("main.sfz"),
            "#define $EXT flac\n<control> default_path=Samples/\n<region> sample=a.$EXT\n<region> sample=*sine\n#include \"Data/tune.txt\"\n",
        )
        .expect("sfz");

        let refs = scan_sfz_references(&dir, &dir.join("main.sfz")).expect("scan");

        assert!(refs.samples.contains(&"Samples/a.flac".to_owned()));
        assert!(refs.includes.contains(&"Data/tune.txt".to_owned()));
        assert!(refs.samples.contains(&"Samples/rel1.flac".to_owned()));
        assert_eq!(refs.samples.len(), 2);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn rejects_escapes_absolute_paths_and_devices() {
        let dir = pack_dir();

        for line in [
            "<region> sample=../../outside/canary.wav",
            "<region> sample=/tmp/outside/canary.wav",
            "<region> sample=..\\..\\outside\\canary.wav",
            "<region> sample=./../../outside/canary.wav",
            "<control> default_path=../../outside/",
        ] {
            std::fs::write(dir.join("evil.sfz"), line).expect("sfz");

            let error = scan_sfz_references(&dir, &dir.join("evil.sfz")).expect_err(line);

            assert!(
                error.contains("escapes")
                    || error.contains("relative")
                    || error.contains("unsupported"),
                "{line}: {error}"
            );
        }

        std::fs::write(dir.join("evil.sfz"), "#include \"../../outside/inc.sfz\"\n").expect("sfz");
        assert!(scan_sfz_references(&dir, &dir.join("evil.sfz")).is_err());

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_flat_library_sfz_lists_every_sample_sfizz_could_read() {
        let dir = pack_dir();

        assert_eq!(
            scan_flat_sfz(&dir, "<region> key=60 sample=Samples/a b.wav\n")
                .unwrap()
                .samples,
            vec!["Samples/a b.wav".to_owned()]
        );

        for text in [
            "<region> foo\tsample=/tmp/outside.wav\n",
            "<region> sample=a.wav lokey=1\n",
            "<region>sample=../x.wav\n",
            "<region> sample=a.wav sample=b.wav\n",
        ] {
            assert!(scan_flat_sfz(&dir, text).is_err(), "{text}");
        }

        let _ = std::fs::remove_dir_all(&dir);
    }
}

pub const MAX_LIBRARY_PATH_BYTES: usize = 512;
pub const MAX_LIBRARY_PATH_DEPTH: usize = 12;

pub fn resolve(base: &str, raw: &str) -> Result<String, String> {
    let raw = raw.trim().replace(['\\', '¥'], "/");

    if raw.is_empty() || raw.contains('\0') {
        return Err("an empty file reference".into());
    }

    if raw.starts_with('/') || raw.as_bytes().get(1) == Some(&b':') {
        return Err(format!("`{raw}` is an absolute path"));
    }

    let mut parts: Vec<&str> = base.split('/').filter(|part| !part.is_empty()).collect();

    for part in raw.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                if parts.pop().is_none() {
                    return Err(format!("`{raw}` points outside the library folder"));
                }
            }
            part => parts.push(part),
        }
    }

    let joined = parts.join("/");

    if parts.is_empty()
        || parts.len() > MAX_LIBRARY_PATH_DEPTH
        || joined.len() > MAX_LIBRARY_PATH_BYTES
    {
        return Err(format!("`{raw}` is not a usable file path"));
    }

    Ok(joined)
}

pub fn folder_of(path: &str) -> &str {
    path.rsplit_once('/').map_or("", |(folder, _)| folder)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn references_resolve_inside_the_library_only() {
        assert_eq!(
            resolve("Presets", "../Samples/C4.wav").unwrap(),
            "Samples/C4.wav"
        );
        assert_eq!(
            resolve("", ".\\Samples\\A 1.wav").unwrap(),
            "Samples/A 1.wav"
        );
        assert!(resolve("Presets", "../../outside.wav").is_err());
        assert!(resolve("", "/etc/passwd").is_err());
        assert!(resolve("", "C:/x.wav").is_err());
        assert_eq!(folder_of("a/b/c.sfz"), "a/b");
        assert_eq!(folder_of("c.sfz"), "");
    }
}

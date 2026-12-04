use sha2::{Digest, Sha256};

pub struct WorkspaceFileType {
    pub extension: &'static str,
    pub aliases: &'static [&'static str],
    pub media_type: &'static str,
    content: Content,
}

#[derive(Clone, Copy)]
enum Content {
    Png,
    Jpeg,
    Gif,
    Webp,
    Pdf,
    Text,
    Mp3,
    Wav,
    Flac,
    Ogg,
}

const DOCUMENT_BYTES: usize = 32 * 1024 * 1024;
const AUDIO_BYTES: usize = 64 * 1024 * 1024;

pub const WORKSPACE_FILE_TYPES: &[WorkspaceFileType] = &[
    WorkspaceFileType {
        extension: "png",
        aliases: &[],
        media_type: "image/png",
        content: Content::Png,
    },
    WorkspaceFileType {
        extension: "jpg",
        aliases: &["jpeg"],
        media_type: "image/jpeg",
        content: Content::Jpeg,
    },
    WorkspaceFileType {
        extension: "gif",
        aliases: &[],
        media_type: "image/gif",
        content: Content::Gif,
    },
    WorkspaceFileType {
        extension: "webp",
        aliases: &[],
        media_type: "image/webp",
        content: Content::Webp,
    },
    WorkspaceFileType {
        extension: "pdf",
        aliases: &[],
        media_type: "application/pdf",
        content: Content::Pdf,
    },
    WorkspaceFileType {
        extension: "txt",
        aliases: &["text", "log"],
        media_type: "text/plain",
        content: Content::Text,
    },
    WorkspaceFileType {
        extension: "md",
        aliases: &["markdown"],
        media_type: "text/markdown",
        content: Content::Text,
    },
    WorkspaceFileType {
        extension: "csv",
        aliases: &[],
        media_type: "text/csv",
        content: Content::Text,
    },
    WorkspaceFileType {
        extension: "tsv",
        aliases: &[],
        media_type: "text/tab-separated-values",
        content: Content::Text,
    },
    WorkspaceFileType {
        extension: "json",
        aliases: &[],
        media_type: "application/json",
        content: Content::Text,
    },
    WorkspaceFileType {
        extension: "yaml",
        aliases: &["yml"],
        media_type: "application/yaml",
        content: Content::Text,
    },
    WorkspaceFileType {
        extension: "xml",
        aliases: &[],
        media_type: "application/xml",
        content: Content::Text,
    },
    WorkspaceFileType {
        extension: "mp3",
        aliases: &[],
        media_type: "audio/mpeg",
        content: Content::Mp3,
    },
    WorkspaceFileType {
        extension: "wav",
        aliases: &["wave"],
        media_type: "audio/wav",
        content: Content::Wav,
    },
    WorkspaceFileType {
        extension: "flac",
        aliases: &[],
        media_type: "audio/flac",
        content: Content::Flac,
    },
    WorkspaceFileType {
        extension: "ogg",
        aliases: &["oga"],
        media_type: "audio/ogg",
        content: Content::Ogg,
    },
];

pub const MAX_FILE_BYTES: usize = AUDIO_BYTES;

pub fn picker_extensions() -> Vec<&'static str> {
    WORKSPACE_FILE_TYPES
        .iter()
        .flat_map(|file_type| {
            std::iter::once(file_type.extension).chain(file_type.aliases.iter().copied())
        })
        .collect()
}

pub fn type_for_name(name: &str) -> Option<&'static WorkspaceFileType> {
    let extension = name.rsplit_once('.')?.1.to_ascii_lowercase();

    WORKSPACE_FILE_TYPES.iter().find(|file_type| {
        file_type.extension == extension || file_type.aliases.contains(&extension.as_str())
    })
}

pub fn type_for_extension(extension: &str) -> Option<&'static WorkspaceFileType> {
    WORKSPACE_FILE_TYPES
        .iter()
        .find(|file_type| file_type.extension == extension)
}

pub fn type_for_media(media_type: &str) -> Option<&'static WorkspaceFileType> {
    WORKSPACE_FILE_TYPES
        .iter()
        .find(|file_type| file_type.media_type == media_type)
}

impl WorkspaceFileType {
    pub fn matches(&self, bytes: &[u8]) -> bool {
        match self.content {
            Content::Png => bytes.starts_with(b"\x89PNG\r\n\x1a\n"),
            Content::Jpeg => bytes.starts_with(&[0xFF, 0xD8, 0xFF]),
            Content::Gif => bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a"),
            Content::Webp => {
                bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP"
            }
            Content::Pdf => bytes.starts_with(b"%PDF-"),
            Content::Text => !bytes.contains(&0) && std::str::from_utf8(bytes).is_ok(),
            Content::Mp3 => bytes.starts_with(b"ID3") || nanomp3::detect(bytes),
            Content::Wav => {
                bytes.len() >= 12
                    && &bytes[0..4] == b"RIFF"
                    && &bytes[8..12] == b"WAVE"
                    && riff_size_matches(bytes)
            }
            Content::Flac => bytes.starts_with(b"fLaC"),
            Content::Ogg => {
                let head = &bytes[..bytes.len().min(512)];

                bytes.starts_with(b"OggS") && contains(head, b"\x01vorbis")
            }
        }
    }

    pub fn compresses(&self) -> bool {
        matches!(self.content, Content::Text)
    }

    pub fn is_audio(&self) -> bool {
        matches!(
            self.content,
            Content::Mp3 | Content::Wav | Content::Flac | Content::Ogg
        )
    }

    pub fn max_bytes(&self) -> usize {
        if self.is_audio() {
            AUDIO_BYTES
        } else {
            DOCUMENT_BYTES
        }
    }
}

fn riff_size_matches(bytes: &[u8]) -> bool {
    let declared = u32::from_le_bytes([bytes[4], bytes[5], bytes[6], bytes[7]]) as usize;
    let rest = bytes.len() - 8;

    declared == rest || declared + 1 == rest
}

fn contains(haystack: &[u8], needle: &[u8]) -> bool {
    haystack
        .windows(needle.len())
        .any(|window| window == needle)
}

pub const ANALYSIS_SUFFIX: &str = ".analysis.json";

pub fn analysis_hash(entry: &str) -> Option<&str> {
    entry
        .strip_suffix(ANALYSIS_SUFFIX)
        .filter(|hash| is_sha256(hash))
}

pub const TAKE_STEM_PREFIX: &str = "take-";

pub fn is_take_stem_file(name: &str) -> bool {
    let plain = ["drums", "bass", "other", "vocals"]
        .iter()
        .any(|stem| name.strip_suffix(".flac") == Some(stem));
    let clean = name
        .strip_prefix("vocals.clean.")
        .and_then(|rest| rest.strip_suffix(".flac"))
        .is_some_and(|rest| {
            !rest.is_empty()
                && !rest.contains("..")
                && rest
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || byte == b'.' || byte == b'-')
        });

    plain || clean
}

pub fn take_stem_sample(sha256: &str, file: &str) -> String {
    format!(
        "{TAKE_STEM_PREFIX}{}-{file}",
        &sha256[..8.min(sha256.len())]
    )
}

pub fn parse_take_stem_sample(name: &str) -> Option<(&str, &str)> {
    let rest = name.strip_prefix(TAKE_STEM_PREFIX)?;
    let (prefix, file) = rest.split_once('-')?;

    (prefix.len() == 8
        && prefix
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
        && is_take_stem_file(file))
    .then_some((prefix, file))
}

pub fn sha256_hex(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

pub fn is_sha256(value: &str) -> bool {
    value.len() == 64
        && value
            .chars()
            .all(|c| c.is_ascii_digit() || ('a'..='f').contains(&c))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn take_stem_samples_name_a_stem_of_a_take() {
        let sha = "0a1b2c3d".repeat(8);
        let name = take_stem_sample(&sha, "vocals.clean.12000-20500.abcd1234.flac");

        assert_eq!(name, "take-0a1b2c3d-vocals.clean.12000-20500.abcd1234.flac");
        assert_eq!(
            parse_take_stem_sample(&name),
            Some(("0a1b2c3d", "vocals.clean.12000-20500.abcd1234.flac"))
        );
        assert_eq!(
            parse_take_stem_sample("take-0a1b2c3d-drums.flac"),
            Some(("0a1b2c3d", "drums.flac"))
        );
        assert!(parse_take_stem_sample("take-0a1b2c3d-../x.flac").is_none());
        assert!(parse_take_stem_sample("take-0A1B2C3D-drums.flac").is_none());
        assert!(parse_take_stem_sample("take-0a1b2c3d-piano.flac").is_none());
    }

    fn wav(declared_extra: u32) -> Vec<u8> {
        let mut bytes = b"RIFF".to_vec();

        bytes.extend_from_slice(&(4 + 8 + declared_extra).to_le_bytes());
        bytes.extend_from_slice(b"WAVEdata\0\0\0\0");

        bytes
    }

    #[test]
    fn audio_is_checked_by_content_and_may_be_larger() {
        let mp3 = type_for_name("takeB.MP3").expect("mp3");
        let wave = type_for_name("vocals.wav").expect("wav");
        let ogg = type_for_name("ref.oga").expect("ogg");
        let head = |codec: &[u8]| {
            let mut page = b"OggS\0\x02".to_vec();

            page.extend_from_slice(&[0; 22]);
            page.extend_from_slice(codec);
            page
        };

        assert!(mp3.matches(b"ID3\x04\0rest") && !mp3.matches(b"not audio"));
        assert!(wave.matches(&wav(0)) && !wave.matches(&wav(64)));
        assert!(
            ogg.matches(&head(b"\x01vorbis"))
                && !ogg.matches(&head(b"OpusHead"))
                && !ogg.matches(b"OggS plain")
        );
        assert!(type_for_name("voice.opus").is_none());
        assert!(type_for_name("take.flac").is_some_and(|flac| flac.matches(b"fLaC\0\0")));
        assert!(mp3.is_audio() && !mp3.compresses());
        assert_eq!(mp3.max_bytes(), 64 * 1024 * 1024);
        assert_eq!(
            type_for_name("brief.pdf").map(WorkspaceFileType::max_bytes),
            Some(32 * 1024 * 1024)
        );
    }

    #[test]
    fn types_are_checked_by_content_not_by_name() {
        let png = type_for_name("Cover.PNG").expect("png");
        let jpeg = type_for_name("photo.jpeg").expect("jpeg");
        let notes = type_for_name("notes.markdown").expect("markdown");

        assert!(png.matches(b"\x89PNG\r\n\x1a\nrest"));
        assert!(!png.matches(b"GIF89a"));
        assert_eq!(jpeg.extension, "jpg");
        assert!(notes.matches("Tempo 120 — тёплый пэд".as_bytes()));
        assert!(!notes.matches(&[0x61, 0x00, 0x62]));
        assert!(!notes.matches(&[0xC3, 0x28]));
        assert!(type_for_name("noextension").is_none());
        assert!(type_for_media("application/pdf").is_some_and(|pdf| pdf.matches(b"%PDF-1.7")));
    }
}

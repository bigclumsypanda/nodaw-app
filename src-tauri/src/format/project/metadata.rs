use crate::format::error::OpenError;
use serde::Deserialize;
use std::collections::BTreeMap;

use super::manifest::{SongMeta, WorkspaceFileMeta};

const MAX_LINE_CHARS: usize = 1_024;
const MAX_COMMENT_CHARS: usize = 4_096;
const MAX_LYRICS_CHARS: usize = 32_768;
const CREDIT_FIELDS: [&str; 8] = [
    "artist",
    "albumArtist",
    "composer",
    "lyricist",
    "producer",
    "copyright",
    "label",
    "website",
];

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ProjectMetadata {
    #[serde(default)]
    authorship: Option<String>,
    #[serde(default)]
    credits: BTreeMap<String, String>,
    #[serde(default)]
    album: Option<String>,
    #[serde(default)]
    genre: Option<String>,
    #[serde(default)]
    year: Option<String>,
    #[serde(default)]
    cover: Option<String>,
    #[serde(default)]
    excluded: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SongMetadata {
    #[serde(default)]
    credits: BTreeMap<String, String>,
    #[serde(default)]
    genre: Option<String>,
    #[serde(default)]
    year: Option<String>,
    #[serde(default)]
    isrc: Option<String>,
    #[serde(default)]
    comment: Option<String>,
    #[serde(default)]
    lyrics: Option<String>,
    #[serde(default)]
    cover: Option<String>,
    #[serde(default)]
    excluded: Vec<String>,
}

pub fn validate(
    project: Option<&serde_json::Value>,
    songs: &[SongMeta],
    files: &[WorkspaceFileMeta],
) -> Result<(), OpenError> {
    if let Some(value) = project {
        let metadata: ProjectMetadata = serde_json::from_value(value.clone())
            .map_err(|error| OpenError::schema_issue("metadata", error.to_string()))?;
        let valid = metadata
            .authorship
            .as_deref()
            .is_none_or(|authorship| authorship == "off")
            && credits(&metadata.credits)
            && [&metadata.album, &metadata.genre]
                .into_iter()
                .all(|value| line(value.as_deref()))
            && metadata.year.as_deref().is_none_or(is_year)
            && cover(metadata.cover.as_deref(), files)
            && excluded(&metadata.excluded, false);

        if !valid {
            return Err(OpenError::schema_issue(
                "metadata",
                "invalid project metadata",
            ));
        }
    }

    for song in songs {
        let Some(value) = &song.metadata else {
            continue;
        };
        let metadata: SongMetadata = serde_json::from_value(value.clone())
            .map_err(|error| OpenError::schema_issue("songs", error.to_string()))?;
        let valid = credits(&metadata.credits)
            && line(metadata.genre.as_deref())
            && metadata.year.as_deref().is_none_or(is_year)
            && metadata.isrc.as_deref().is_none_or(is_isrc)
            && text(metadata.comment.as_deref(), MAX_COMMENT_CHARS)
            && text(metadata.lyrics.as_deref(), MAX_LYRICS_CHARS)
            && cover(metadata.cover.as_deref(), files)
            && excluded(&metadata.excluded, true);

        if !valid {
            return Err(OpenError::schema_issue(
                "songs",
                format!("invalid metadata of song {}", song.id),
            ));
        }
    }

    Ok(())
}

fn credits(credits: &BTreeMap<String, String>) -> bool {
    credits
        .iter()
        .all(|(key, value)| CREDIT_FIELDS.contains(&key.as_str()) && line(Some(value)))
}

fn excluded(names: &[String], song: bool) -> bool {
    let mut seen = std::collections::BTreeSet::new();

    names.iter().all(|name| {
        (CREDIT_FIELDS.contains(&name.as_str()) || (song && name == "cover"))
            && seen.insert(name.as_str())
    })
}

fn line(value: Option<&str>) -> bool {
    value.is_none_or(|value| {
        !value.trim().is_empty()
            && value.chars().count() <= MAX_LINE_CHARS
            && !value.chars().any(char::is_control)
    })
}

fn text(value: Option<&str>, limit: usize) -> bool {
    value.is_none_or(|value| {
        !value.trim().is_empty()
            && value.chars().count() <= limit
            && !value
                .chars()
                .any(|character| character.is_control() && character != '\n' && character != '\t')
    })
}

fn is_year(value: &str) -> bool {
    value.len() == 4 && value.bytes().all(|byte| byte.is_ascii_digit())
}

fn is_isrc(value: &str) -> bool {
    let compact: Vec<u8> = value.bytes().filter(|byte| *byte != b'-').collect();

    compact.len() == 12
        && compact[..2].iter().all(u8::is_ascii_uppercase)
        && compact[2..5]
            .iter()
            .all(|byte| byte.is_ascii_uppercase() || byte.is_ascii_digit())
        && compact[5..].iter().all(u8::is_ascii_digit)
}

fn cover(id: Option<&str>, files: &[WorkspaceFileMeta]) -> bool {
    id.is_none_or(|id| {
        files.iter().any(|file| {
            file.id == id
                && matches!(
                    file.media_type.as_str(),
                    "image/png" | "image/jpeg" | "image/webp"
                )
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn picture() -> WorkspaceFileMeta {
        WorkspaceFileMeta {
            id: "f1".into(),
            name: "cover.png".into(),
            media_type: "image/png".into(),
            size: 10,
            sha256: "a".repeat(64),
            added_at: "now".into(),
            analysis: None,
        }
    }

    fn song(metadata: serde_json::Value) -> SongMeta {
        SongMeta {
            id: "s1".into(),
            name: "One".into(),
            created_at: "now".into(),
            updated_at: "now".into(),
            frozen: Vec::new(),
            metadata: Some(metadata),
        }
    }

    #[test]
    fn metadata_naming_a_declared_picture_and_known_credits_opens() {
        let project = json!({ "authorship": "off", "album": "Tapes", "year": "2026", "cover": "f1", "credits": { "artist": "Ada" }, "excluded": ["lyricist"] });
        let songs = [song(
            json!({ "isrc": "UA-ABC-26-00001", "lyrics": "one\ntwo", "credits": { "composer": "Ilya" }, "excluded": ["cover", "producer"] }),
        )];

        assert!(validate(Some(&project), &songs, &[picture()]).is_ok());
    }

    #[test]
    fn unknown_fields_missing_covers_and_bad_values_are_refused() {
        for project in [
            json!({ "mood": "calm" }),
            json!({ "credits": { "drummer": "Ada" } }),
            json!({ "cover": "f9" }),
            json!({ "year": "26" }),
            json!({ "authorship": "maybe" }),
            json!({ "album": "  " }),
            json!({ "excluded": ["cover"] }),
            json!({ "excluded": ["artist", "artist"] }),
        ] {
            assert!(
                validate(Some(&project), &[], &[picture()]).is_err(),
                "{project}"
            );
        }

        for metadata in [
            json!({ "isrc": "nope" }),
            json!({ "genre": "a\nb" }),
            json!({ "comment": "x\u{0}" }),
        ] {
            assert!(
                validate(None, &[song(metadata.clone())], &[picture()]).is_err(),
                "{metadata}"
            );
        }
    }
}

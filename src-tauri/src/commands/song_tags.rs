use std::io::Cursor;

use lofty::config::WriteOptions;
use lofty::ogg::tag::VorbisComments;
use lofty::picture::{MimeType, Picture, PictureType};
use lofty::prelude::{Accessor, TagExt};
use lofty::tag::{ItemKey, ItemValue, Tag, TagItem, TagType};
use serde::Deserialize;

use crate::commands::song_cover::CoverImage;

const MAX_LINE_CHARS: usize = 1_024;
const MAX_COMMENT_CHARS: usize = 4_096;
const MAX_LYRICS_CHARS: usize = 32_768;
const CREDITS_DESCRIPTION: &str = "Content credits";
const ENCODER: &str = "NoDAW";

#[derive(Debug, Clone, Default, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SongTags {
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub artist: Option<String>,
    #[serde(default)]
    pub album_artist: Option<String>,
    #[serde(default)]
    pub album: Option<String>,
    #[serde(default)]
    pub composer: Option<String>,
    #[serde(default)]
    pub lyricist: Option<String>,
    #[serde(default)]
    pub producer: Option<String>,
    #[serde(default)]
    pub copyright: Option<String>,
    #[serde(default)]
    pub label: Option<String>,
    #[serde(default)]
    pub isrc: Option<String>,
    #[serde(default)]
    pub genre: Option<String>,
    #[serde(default)]
    pub date: Option<String>,
    #[serde(default)]
    pub track: Option<u32>,
    #[serde(default)]
    pub track_total: Option<u32>,
    #[serde(default)]
    pub bpm: Option<u32>,
    #[serde(default)]
    pub key: Option<String>,
    #[serde(default)]
    pub comment: Option<String>,
    #[serde(default)]
    pub lyrics: Option<String>,
    #[serde(default)]
    pub website: Option<String>,
    #[serde(default)]
    pub cover: Option<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TagContainer {
    Mp3,
    Wav,
    Flac,
    Ogg,
}

impl SongTags {
    pub fn validate(&self) -> Result<(), String> {
        let lines = [
            ("title", &self.title),
            ("artist", &self.artist),
            ("album artist", &self.album_artist),
            ("album", &self.album),
            ("composer", &self.composer),
            ("lyricist", &self.lyricist),
            ("producer", &self.producer),
            ("copyright", &self.copyright),
            ("label", &self.label),
            ("genre", &self.genre),
            ("website", &self.website),
        ];

        for (name, value) in lines {
            check_text(name, value.as_deref(), MAX_LINE_CHARS, false)?;
        }

        check_text("comment", self.comment.as_deref(), MAX_COMMENT_CHARS, true)?;
        check_text("lyrics", self.lyrics.as_deref(), MAX_LYRICS_CHARS, true)?;

        if let Some(date) = present(&self.date) {
            if !is_date(date) {
                return Err(format!("the date `{date}` is not YYYY or YYYY-MM-DD"));
            }
        }

        if let Some(isrc) = present(&self.isrc) {
            if !is_isrc(isrc) {
                return Err(format!("`{isrc}` is not an ISRC (CC-XXX-YY-NNNNN)"));
            }
        }

        if let Some(key) = present(&self.key) {
            if key.chars().count() > 3 {
                return Err(format!("the key `{key}` is longer than 3 characters"));
            }
        }

        if self.bpm.is_some_and(|bpm| bpm == 0 || bpm > 999) {
            return Err("the BPM is 1 to 999".into());
        }

        if let Some(cover) = present(&self.cover) {
            if !crate::format::workspace_files::is_sha256(cover) {
                return Err("the cover is not a stored picture".into());
            }
        }

        Ok(())
    }

    // ID3v2.3, not v2.4: Windows Explorer and many devices miss v2.4 covers.
    pub fn write(
        &self,
        bytes: Vec<u8>,
        container: TagContainer,
        credits: Option<&str>,
        cover: Option<&CoverImage>,
    ) -> Result<Vec<u8>, String> {
        let credits = credits.map(str::trim).filter(|credits| !credits.is_empty());
        let mut file = Cursor::new(bytes);
        let options = WriteOptions::new().use_id3v23(true);

        match container {
            TagContainer::Mp3 => save(
                &self.tag(TagType::Id3v2, credits, cover),
                &mut file,
                options,
            )?,
            TagContainer::Flac | TagContainer::Ogg => {
                let mut comments =
                    VorbisComments::from(self.tag(TagType::VorbisComments, credits, cover));

                if let Some(website) = present(&self.website) {
                    comments.insert("WEBSITE".to_owned(), website.to_owned());
                }

                file.set_position(0);
                comments
                    .save_to(&mut file, options)
                    .map_err(|error| format!("could not write the song's tags: {error}"))?;
            }
            TagContainer::Wav => {
                save(&self.riff_info(credits), &mut file, options)?;
                save(
                    &self.tag(TagType::Id3v2, credits, cover),
                    &mut file,
                    options,
                )?;
            }
        }

        Ok(file.into_inner())
    }

    fn tag(&self, tag_type: TagType, credits: Option<&str>, cover: Option<&CoverImage>) -> Tag {
        let mut tag = Tag::new(tag_type);

        self.fill(&mut tag);

        let lines = [
            (ItemKey::AlbumArtist, &self.album_artist),
            (ItemKey::Lyricist, &self.lyricist),
            (ItemKey::Label, &self.label),
            (ItemKey::Isrc, &self.isrc),
            (ItemKey::InitialKey, &self.key),
            (ItemKey::TrackArtistUrl, &self.website),
        ];

        for (key, value) in lines {
            if let Some(value) = present(value) {
                tag.insert_text(key, value.to_owned());
            }
        }

        let id3 = tag_type == TagType::Id3v2;

        if let Some(bpm) = self.bpm {
            tag.insert_text(
                if id3 {
                    ItemKey::IntegerBpm
                } else {
                    ItemKey::Bpm
                },
                bpm.to_string(),
            );
        }

        if let Some(lyrics) = present(&self.lyrics) {
            tag.insert_text(
                if id3 {
                    ItemKey::UnsyncLyrics
                } else {
                    ItemKey::Lyrics
                },
                lyrics.to_owned(),
            );
        }

        if let Some(comment) = present(&self.comment) {
            tag.insert_text(ItemKey::Comment, comment.to_owned());
        }

        if let Some(credits) = credits {
            if id3 {
                let mut item = TagItem::new(ItemKey::Comment, ItemValue::Text(credits.to_owned()));

                item.set_description(CREDITS_DESCRIPTION.to_owned());
                tag.push(item);
            } else {
                tag.insert_text(ItemKey::Description, credits.to_owned());
            }
        }

        if let Some(cover) = cover {
            tag.push_picture(
                Picture::unchecked(cover.data.clone())
                    .pic_type(PictureType::CoverFront)
                    .mime_type(MimeType::Jpeg)
                    .build(),
            );
        }

        tag
    }

    fn riff_info(&self, credits: Option<&str>) -> Tag {
        let mut tag = Tag::new(TagType::RiffInfo);

        self.fill(&mut tag);

        let comment = [present(&self.comment), credits]
            .into_iter()
            .flatten()
            .collect::<Vec<_>>()
            .join("\n\n");

        if !comment.is_empty() {
            tag.insert_text(ItemKey::Comment, comment);
        }

        tag
    }

    fn fill(&self, tag: &mut Tag) {
        let lines = [
            (ItemKey::TrackTitle, &self.title),
            (ItemKey::TrackArtist, &self.artist),
            (ItemKey::AlbumTitle, &self.album),
            (ItemKey::Composer, &self.composer),
            (ItemKey::Producer, &self.producer),
            (ItemKey::CopyrightMessage, &self.copyright),
            (ItemKey::Genre, &self.genre),
            (ItemKey::RecordingDate, &self.date),
        ];

        for (key, value) in lines {
            if let Some(value) = present(value) {
                tag.insert_text(key, value.to_owned());
            }
        }

        if let Some(track) = self.track {
            tag.set_track(track);
        }

        if let Some(total) = self.track_total {
            tag.set_track_total(total);
        }

        tag.insert_text(ItemKey::EncoderSoftware, ENCODER.to_owned());
    }
}

fn save(tag: &Tag, file: &mut Cursor<Vec<u8>>, options: WriteOptions) -> Result<(), String> {
    file.set_position(0);

    tag.save_to(file, options)
        .map_err(|error| format!("could not write the song's tags: {error}"))
}

fn present(value: &Option<String>) -> Option<&str> {
    value
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
}

fn check_text(
    name: &str,
    value: Option<&str>,
    limit: usize,
    multiline: bool,
) -> Result<(), String> {
    let Some(value) = value else {
        return Ok(());
    };

    if value.chars().count() > limit {
        return Err(format!("the {name} is longer than {limit} characters"));
    }

    let control = value.chars().any(|character| {
        character.is_control() && !(multiline && (character == '\n' || character == '\t'))
    });

    if control {
        return Err(format!("the {name} holds a control character"));
    }

    Ok(())
}

fn is_date(value: &str) -> bool {
    let bytes = value.as_bytes();
    let digits = |range: std::ops::Range<usize>| bytes[range].iter().all(u8::is_ascii_digit);

    match bytes.len() {
        4 => digits(0..4),
        10 => digits(0..4) && bytes[4] == b'-' && digits(5..7) && bytes[7] == b'-' && digits(8..10),
        _ => false,
    }
}

fn is_isrc(value: &str) -> bool {
    let compact: Vec<u8> = value.bytes().filter(|byte| *byte != b'-').collect();

    compact.len() == 12
        && compact[..2].iter().all(u8::is_ascii_uppercase)
        && compact[2..5].iter().all(u8::is_ascii_alphanumeric)
        && compact[5..].iter().all(u8::is_ascii_digit)
}

#[cfg(test)]
#[path = "song_tags_tests.rs"]
mod tests;

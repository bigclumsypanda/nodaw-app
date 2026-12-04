use lofty::file::{AudioFile, TaggedFileExt};
use lofty::probe::Probe;
use lofty::tag::{Accessor, ItemKey, TagType};

use super::*;
use crate::commands::format_export::AudioFormat;

fn tone() -> Vec<f32> {
    (0..4_800)
        .flat_map(|frame| {
            let sample = (frame as f32 * 0.05).sin() * 0.25;

            [sample, sample]
        })
        .collect()
}

fn tags() -> SongTags {
    SongTags {
        title: Some("Northern Lights".into()),
        artist: Some("Ада Ветер".into()),
        album_artist: Some("Ада Ветер".into()),
        album: Some("Winter Tapes".into()),
        composer: Some("Ada Veter".into()),
        lyricist: Some("Ilya Sneg".into()),
        producer: Some("Ada Veter".into()),
        copyright: Some("© 2026 Ada Veter".into()),
        label: Some("Snowfield".into()),
        isrc: Some("UA-ABC-26-00012".into()),
        genre: Some("Ambient".into()),
        date: Some("2026".into()),
        track: Some(3),
        track_total: Some(9),
        bpm: Some(92),
        key: Some("F#m".into()),
        comment: Some("Mixed at night".into()),
        lyrics: Some("Line one\nLine two".into()),
        website: Some("https://example.org".into()),
        cover: None,
    }
}

fn cover() -> CoverImage {
    let picture = image::RgbImage::from_pixel(64, 64, image::Rgb([30, 60, 90]));
    let mut data = Vec::new();

    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut data, 80)
        .encode_image(&picture)
        .unwrap();

    CoverImage { data }
}

fn read(bytes: Vec<u8>) -> lofty::file::TaggedFile {
    Probe::new(Cursor::new(bytes))
        .guess_file_type()
        .unwrap()
        .read()
        .unwrap()
}

#[test]
fn flac_and_ogg_carry_every_field_the_credits_and_the_cover() {
    for (format, container) in [
        (AudioFormat::Flac, TagContainer::Flac),
        (AudioFormat::Ogg, TagContainer::Ogg),
    ] {
        let encoded = format.encode(&tone(), 48_000, None, None).unwrap();
        let written = tags()
            .write(
                encoded,
                container,
                Some("Salamander Grand Piano — CC-BY-3.0"),
                Some(&cover()),
            )
            .unwrap();
        let website = b"WEBSITE=https://example.org";

        assert!(
            written
                .windows(website.len())
                .any(|window| window == website),
            "{format:?} carries its website"
        );

        let file = read(written);
        let tag = file.tag(TagType::VorbisComments).unwrap();

        assert_eq!(tag.title().as_deref(), Some("Northern Lights"));
        assert_eq!(tag.artist().as_deref(), Some("Ада Ветер"));
        assert_eq!(tag.get_string(ItemKey::Composer), Some("Ada Veter"));
        assert_eq!(
            tag.get_string(ItemKey::CopyrightMessage),
            Some("© 2026 Ada Veter")
        );
        assert_eq!(tag.get_string(ItemKey::Isrc), Some("UA-ABC-26-00012"));
        assert_eq!(
            tag.get_string(ItemKey::Description),
            Some("Salamander Grand Piano — CC-BY-3.0")
        );
        assert_eq!((tag.track(), tag.track_total()), (Some(3), Some(9)));
        assert_eq!(tag.pictures().len(), 1, "{format:?}");
        assert_eq!(tag.pictures()[0].pic_type(), PictureType::CoverFront);
    }
}

#[test]
fn wav_carries_riff_info_and_an_id3_chunk_with_the_cover() {
    let encoded = AudioFormat::Wav24
        .encode(&tone(), 48_000, None, None)
        .unwrap();
    let file = read(
        tags()
            .write(
                encoded,
                TagContainer::Wav,
                Some("Pack credits"),
                Some(&cover()),
            )
            .unwrap(),
    );
    let info = file.tag(TagType::RiffInfo).unwrap();
    let id3 = file.tag(TagType::Id3v2).unwrap();

    assert_eq!(info.title().as_deref(), Some("Northern Lights"));
    assert_eq!(
        info.comment().as_deref(),
        Some("Mixed at night\n\nPack credits")
    );
    assert_eq!(id3.album().as_deref(), Some("Winter Tapes"));
    assert_eq!(id3.get_string(ItemKey::Lyricist), Some("Ilya Sneg"));
    assert_eq!(
        id3.get_string(ItemKey::UnsyncLyrics),
        Some("Line one\nLine two")
    );
    assert_eq!(id3.get_string(ItemKey::IntegerBpm), Some("92"));
    assert_eq!(id3.pictures().len(), 1);
    assert!(file.properties().duration().as_millis() >= 99);
}

#[test]
fn empty_fields_are_left_out_and_bad_values_refused() {
    let encoded = AudioFormat::Flac
        .encode(&tone(), 48_000, None, None)
        .unwrap();
    let only_title = SongTags {
        title: Some("Only".into()),
        artist: Some("   ".into()),
        ..SongTags::default()
    };
    let file = read(
        only_title
            .write(encoded, TagContainer::Flac, None, None)
            .unwrap(),
    );
    let tag = file.tag(TagType::VorbisComments).unwrap();

    assert_eq!(tag.artist(), None);
    assert!(tag.pictures().is_empty());

    for bad in [
        SongTags {
            date: Some("26".into()),
            ..SongTags::default()
        },
        SongTags {
            isrc: Some("ua-abc-26-1".into()),
            ..SongTags::default()
        },
        SongTags {
            title: Some("a\0b".into()),
            ..SongTags::default()
        },
        SongTags {
            bpm: Some(0),
            ..SongTags::default()
        },
        SongTags {
            cover: Some("../cover.png".into()),
            ..SongTags::default()
        },
    ] {
        assert!(bad.validate().is_err(), "{bad:?}");
    }

    assert!(tags().validate().is_ok());
}

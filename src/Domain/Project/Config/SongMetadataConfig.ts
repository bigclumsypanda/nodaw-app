// Bounds mirrored by native `format/project/metadata.rs` and `commands/song_tags.rs`.
export const SONG_CREDIT_FIELDS = ["artist", "albumArtist", "composer", "lyricist", "producer", "copyright", "label", "website"] as const;

export const SONG_EXCLUSIONS = [...SONG_CREDIT_FIELDS, "cover"] as const;

export const SONG_METADATA_LIMITS = {
  lineChars: 1024,
  commentChars: 4096,
  lyricsChars: 32768,
} as const;

export const ISRC_PATTERN = /^[A-Z]{2}-?[A-Z0-9]{3}-?\d{2}-?\d{5}$/;

export const YEAR_PATTERN = /^\d{4}$/;

export const COPYRIGHT_PLACEHOLDERS = { year: "{year}", artist: "{artist}" } as const;

export const DEFAULT_COPYRIGHT_TEMPLATE = "© {year} {artist}";

export const COVER_MEDIA_TYPES: readonly string[] = ["image/png", "image/jpeg", "image/webp"];

export const COVER_MIN_EDGE = 1400;
export const COVER_ADVISED_EDGE = 3000;

export const SONG_LEVEL_CREDITS = ["artist", "composer", "lyricist", "producer", "copyright"] as const;

export const ALBUM_LEVEL_CREDITS = ["artist", "albumArtist", "composer", "lyricist", "producer", "label", "copyright", "website"] as const;

export const TKEY_MINOR_MODES: ReadonlySet<string> = new Set(["minor", "aeolian", "dorian", "phrygian", "locrian"]);

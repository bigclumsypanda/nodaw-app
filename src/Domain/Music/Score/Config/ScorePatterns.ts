export const SCORE_PATCH_NAME_PATTERN = /^[a-z0-9][a-z0-9_-]*$/u;

export const SCORE_REFERENCE_ASSET_PATTERN = /^reference-[0-9a-f]{8}\.(?:wav|flac|ogg|mp3)$/u;

export const SCORE_LINE_HEADS: ReadonlySet<string> = new Set(["song", "form", "section", "chords", "track", "layer", "patch", "plugin", "amp", "cab", "take", "reference", "macro", "mix", "master"]);
export const NO_GEAR = "none";
// Mirrored by `gear_kind` in src-tauri/src/commands/project_samples.rs, which also checks the hash against the bytes.
export const SCORE_GEAR_ASSET_PATTERN = /^(?=amp-.*\.nam$|cab-.*\.wav$)(amp|cab)-[0-9a-f]{8}-[a-z0-9][a-z0-9-]{0,47}\.(?:nam|wav)$/u;

export const SCORE_PLUGIN_SLUG_PATTERN = /^[a-z][a-z0-9-]{0,31}$/u;

export const SCORE_PLUGIN_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u;

// CLAP only recommends reverse-DNS; vendors ship ids with spaces and commas (sforzando).
export const PLUGIN_ID_PATTERN = /^[^\s"\p{Cc}](?:[^"\p{Cc}]{0,253}[^\s"\p{Cc}])?$/u;

export const SCORE_PLUGIN_SOUND_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/u;

export const SCORE_PLUGIN_SOUND_REFERENCE = /^plugin\/([a-z][a-z0-9-]{0,31})\/([a-z0-9][a-z0-9-]{0,63})$/u;

export const SCORE_PLUGIN_PARAM_TARGET = /^sound\.param:(\d{1,10})$/u;

export const SCORE_CHAIN_PARAM_TARGET = /^chain\.param:(\d{1,10})$/u;

export const SCORE_TAKE_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/u;

export const SCORE_TAKE_FILE_PATTERN = /^f[1-9][0-9]{0,3}$/u;

export const TAKE_STEMS: readonly string[] = ["vocals", "drums", "bass", "other", "original"];

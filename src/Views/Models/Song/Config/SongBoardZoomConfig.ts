export const SONG_BOARD_TRACK_HEADER_WIDTH = 344;
export const SONG_BOARD_ROW_HEIGHT = 104;
export const SONG_BOARD_COMPACT_ROW_HEIGHT = 84;

export const SONG_BOARD_EFFECT_LINE_HEIGHT = 26;

export const SONG_BOARD_DEFAULT_PIXELS_PER_BAR = 26;
export const SONG_BOARD_MIN_PIXELS_PER_BAR = 8;
export const SONG_BOARD_MAX_PIXELS_PER_BAR = 160;
export const SONG_BOARD_MAX_FIT_PIXELS_PER_BAR = 64;
export const SONG_BOARD_ZOOM_FACTOR = 1.25;

export const SONG_BOARD_MIN_SECTION_WIDTH = 84;

export const SONG_BOARD_FIT_MARGIN = 2;

// The scrollbar floats over the board's right edge on WebKit; without this room it covers the last clip's resize edge.
export const SONG_BOARD_END_GUTTER = 24;

export const SONG_BOARD_MAX_NOTES_PER_CELL = 96;
export const SONG_BOARD_NOTE_GRID = Object.freeze({ slots: 128, rows: 24 });

export const SONG_BOARD_NOTE_LAYOUT = Object.freeze({ insetX: 6, insetY: 14, thickness: 3, floor: 0.1, span: 0.72, minLength: 0.015 });
export const SONG_BOARD_COMPACT_NOTE_THICKNESS = 2;

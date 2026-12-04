export const STRING_TUNINGS = {
  standard: [40, 45, 50, 55, 59, 64],
  "drop-d": [38, 45, 50, 55, 59, 64],
  "half-step-down": [39, 44, 49, 54, 58, 63],
  dadgad: [38, 45, 50, 55, 57, 62],
  "open-g": [38, 43, 50, 55, 59, 62],
  bass: [28, 33, 38, 43],
  "bass-5": [23, 28, 33, 38, 43],
} as const satisfies Record<string, readonly number[]>;

export const FRET_SPAN = 4;

export const MAX_BASE_FRET = 12;

export const OPEN_STRING_MAX_BASE_FRET = 4;

export const MIN_CHORD_STRINGS = 3;

export const MAX_TUNING_STRINGS = 8;

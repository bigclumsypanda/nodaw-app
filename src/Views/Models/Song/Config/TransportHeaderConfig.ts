export const TRANSPORT_TEMPO_RANGE = { min: 20, max: 400 } as const;

export const TRANSPORT_TEMPO_DRAG_PX = 3;

export const TRANSPORT_TEMPO_DRAG_THRESHOLD = 3;

export const TRANSPORT_TEMPO_WHEEL_COMMIT_MS = 400;

export const TRANSPORT_KEY_FAMILIES: readonly string[] = ["major", "minor"];

export const TRANSPORT_KEY_MODES: readonly string[] = ["dorian", "phrygian", "lydian", "mixolydian", "locrian"];

export const TRANSPORT_MODE_FAMILY: Readonly<Record<string, string>> = { major: "major", ionian: "major", minor: "minor", aeolian: "minor" };

export const TRANSPORT_SHARP_MODES: readonly string[] = ["minor", "aeolian", "dorian", "phrygian", "locrian"];

export const TRANSPORT_FLAT_TONICS: readonly string[] = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
export const TRANSPORT_SHARP_TONICS: readonly string[] = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "G#", "A", "Bb", "B"];

export const TRANSPORT_WHITE_KEYS: readonly number[] = [0, 2, 4, 5, 7, 9, 11];
export const TRANSPORT_BLACK_KEYS: readonly { readonly pc: number; readonly after: number }[] = [
  { pc: 1, after: 0 },
  { pc: 3, after: 1 },
  { pc: 6, after: 3 },
  { pc: 8, after: 4 },
  { pc: 10, after: 5 },
];

export const TRANSPORT_METER_PRESETS: readonly string[] = ["2/4", "3/4", "4/4", "5/4", "6/8", "7/8", "9/8", "12/8"];

export const TRANSPORT_METER_UNITS: readonly number[] = [2, 4, 8, 16];

export const TRANSPORT_METER_BEATS = { min: 1, max: 32 } as const;

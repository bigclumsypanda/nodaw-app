export const CHORD_STYLES = ["strum", "pick", "piano"] as const;

export const BASS_STYLES = ["root8", "walking", "octave", "syncopated"] as const;

export const DEFAULT_STRUM_PATTERN = "d . d u . u d u";

export const STRUM_SPREAD_MS = { slow: 25, fast: 8 } as const;

export const STRUM_REFERENCE_BPM = 100;

export const UPSTROKE_STRINGS = 4;

export const STROKE_VELOCITY = { up: 0.82, perString: 0.96, muted: 0.7 } as const;

export const MUTED_STROKE_MS = 45;

export const RING_BARS = 1;

export const PICK_PATTERNS = {
  travis: "p m t i p m t i",
  arpeggio: "p t i m a m i t",
  pinch: "p+a . t i p+m . t i",
  ballad: "p i m a",
} as const satisfies Record<string, string>;

export const PIANO_LEFT_HANDS = ["root", "octave", "fifth", "broken", "none"] as const;

export const PIANO_RIGHT_HAND_LOW = 55;

export const PIANO_LEFT_HAND_LOW = 36;

export const PIANO_ROLL_MS = { min: 20, max: 60 } as const;

export const PIANO_VELOCITY = { leftHand: 0.88, topVoice: 1.08 } as const;

export const BASS_ROOT_LOW = 28;

export const BASS_APPROACH = { root8: 0.4, walking: 1, octave: 0.3, syncopated: 0.4 } as const;

export const BASS_GHOST = { chance: 0.1, velocity: 0.6 } as const;

export const SYNCOPATED_BASS = [
  { step: 0, note: "root", accent: true },
  { step: 3, note: "dead", accent: false },
  { step: 6, note: "root", accent: false },
  { step: 8, note: "octave", accent: true },
  { step: 10, note: "fifth", accent: false },
  { step: 11, note: "dead", accent: false },
  { step: 14, note: "root", accent: false },
] as const;

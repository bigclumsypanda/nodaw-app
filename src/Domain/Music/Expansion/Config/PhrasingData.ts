export const DYNAMICS = { pp: 32, p: 46, mp: 62, mf: 78, f: 94, ff: 110 } as const;

export const PHRASE_SHAPES = ["arch", "rise", "fall", "flat"] as const;

export const PEDAL_MODES = ["auto", "off", "hold"] as const;

export const PHRASE_LENGTHS = ["auto", "1", "2", "4"] as const;

export const ROLE_PHRASING: Readonly<Record<string, { readonly shape: (typeof PHRASE_SHAPES)[number]; readonly expression: boolean; readonly vibrato: number; readonly pedal: boolean }>> = {
  lead: { shape: "arch", expression: true, vibrato: 0.4, pedal: false },
  pad: { shape: "arch", expression: true, vibrato: 0, pedal: false },
  keys: { shape: "arch", expression: false, vibrato: 0, pedal: true },
  arp: { shape: "flat", expression: false, vibrato: 0, pedal: false },
  bass: { shape: "flat", expression: false, vibrato: 0, pedal: false },
};

export const PHRASE_GAP_BARS = 0.5;

export const MAX_PHRASE_BARS = 4;

export const ARC = { low: 0.86, high: 1.1 } as const;

export const CONTOUR = { perSemitone: 0.004, max: 0.06 } as const;

export const PHRASE_END = { velocity: 0.9, length: 1.1 } as const;

export const EXPRESSION_RANGE = { low: 104, high: 127 } as const;

export const SWELL = { from: 0.85, ms: 180, minNoteMs: 600 } as const;

export const CONTROL_STEP_MS = 20;

export const CONTROL_MIN_CHANGE = 2;

export const VIBRATO = { delayMs: 300, riseMs: 250, riseSteps: 6, minNoteMs: 600 } as const;

export const PEDAL_TIMING = { downMs: 30, upMs: 20 } as const;

export const MAX_PHRASING_CONTROLS_PER_CLIP = 4_096;

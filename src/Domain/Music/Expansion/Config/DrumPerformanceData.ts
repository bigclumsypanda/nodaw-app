export const DRUM_GRACES = {
  flam: [{ minMs: 15, maxMs: 30, velocityScale: 0.55 }],
  drag: [{ minMs: 30, maxMs: 40, velocityScale: 0.45 }, { minMs: 14, maxMs: 20, velocityScale: 0.5 }],
} as const;

export const GHOST_WEIGHTS = {
  beforeBackbeat: 0.6,
  afterBackbeat: 0.45,
  offBeat: 0.2,
  other: 0.25,
};

export const DRUM_FILL_STYLES: Readonly<Record<string, "toms" | "snare" | "sparse">> = {
  straight: "toms",
  rock: "toms",
  pushed: "toms",
  funk: "snare",
  latin: "snare",
  jazz: "sparse",
  hiphop: "sparse",
  laidback: "sparse",
  swing8: "sparse",
  swing16: "sparse",
  shuffle: "sparse",
};

export const DRUM_FILL_SIZES: Readonly<Record<string, number>> = { quarter: 960, half: 1_920, bar: Number.MAX_SAFE_INTEGER };

export const DRUM_FILL_DEFAULTS = { size: "half", intensity: 0.6 };

export const FILL_TOM_RUN: readonly string[] = ["s", "t1", "t2", "t3"];

export const DRUM_RING_TICKS = { short: 480, ringing: 1_920 };

export const RINGING_LANES: readonly string[] = ["o", "hh", "c", "c2", "sp", "ch", "r", "rb"];

export const CHOKING_HATS: readonly string[] = ["h", "p", "o", "hh"];

export const HALF_OPEN_MAX_TICKS = 480;

export const SIXTEENTHS_PER_BEAT = 4;

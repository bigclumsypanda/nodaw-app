import type { FxKindSpec } from "../Types/FxKindSpec";

export const FX_KINDS = {
  eq: { params: { hp: { range: [20, 20_000], fallback: 0 }, lp: { range: [20, 20_000], fallback: 0 } }, words: [], flags: [], args: "bands" },
  comp: {
    params: {
      thr: { range: [-60, 0], fallback: -18 },
      ratio: { range: [1, 20], fallback: 4 },
      att: { range: [0.1, 200], fallback: 10 },
      rel: { range: [5, 2000], fallback: 120 },
      knee: { range: [0, 24], fallback: 6 },
      makeup: { range: [-24, 24], fallback: 0 },
      mix: { range: [0, 1], fallback: 1 },
    },
    words: ["sc"],
    flags: [],
    args: "none",
  },
  sat: { params: { drive: { range: [0, 24], fallback: 6 }, tone: { range: [-1, 1], fallback: 0 }, mix: { range: [0, 1], fallback: 1 } }, words: [], flags: [], args: "none" },
  transient: { params: { attack: { range: [-1, 1], fallback: 0 }, sustain: { range: [-1, 1], fallback: 0 }, out: { range: [-12, 12], fallback: 0 } }, words: [], flags: [], args: "none" },
  chorus: {
    params: {
      voices: { range: [2, 4], fallback: 3 },
      rate: { range: [0.05, 8], fallback: 0.6 },
      depth: { range: [0, 20], fallback: 6 },
      spread: { range: [0, 1], fallback: 0.8 },
      mix: { range: [0, 1], fallback: 0.35 },
    },
    words: [],
    flags: [],
    args: "none",
  },
  tremolo: { params: { rate: { range: [0.1, 15], fallback: 4.5 }, depth: { range: [0, 1], fallback: 0.4 }, spread: { range: [0, 1], fallback: 0.5 } }, words: [], flags: [], args: "none" },
  delay: {
    params: {
      ms: { range: [1, 2000], fallback: 0 },
      fb: { range: [0, 0.95], fallback: 0.35 },
      mix: { range: [0, 1], fallback: 0.25 },
      damp: { range: [0, 0.95], fallback: 0.3 },
    },
    words: [],
    flags: ["pingpong"],
    args: "note",
  },
  reverb: {
    params: {
      room: { range: [0, 1], fallback: 0.5 },
      mix: { range: [0, 1], fallback: 0.25 },
      pre: { range: [0, 500], fallback: 0 },
      lowcut: { range: [0, 20_000], fallback: 180 },
      highcut: { range: [0, 20_000], fallback: 12_000 },
    },
    words: [],
    flags: [],
    args: "space",
  },
  limit: { params: { ceiling: { range: [-12, 0], fallback: -1 }, rel: { range: [5, 2000], fallback: 120 } }, words: [], flags: [], args: "none" },
  width: { params: { width: { range: [0, 2], fallback: 1 }, mono: { range: [0, 300], fallback: 0 } }, words: [], flags: [], args: "none" },
  aw: { params: { mix: { range: [0, 1], fallback: 1 } }, words: [], flags: [], args: "algorithm" },
  plugin: { params: {}, words: [], flags: [], args: "plugin" },
  tapestop: { params: { beats: { range: [0.25, 16], fallback: 2 }, curve: { range: [0.25, 4], fallback: 1.5 } }, words: [], flags: [], args: "positions" },
} satisfies Record<string, FxKindSpec>;

export type FxKind = keyof typeof FX_KINDS;

export const FX_AUTOMATABLE: Readonly<Partial<Record<FxKind, readonly string[]>>> = {
  comp: ["thr", "ratio", "mix"],
  sat: ["drive", "mix"],
  delay: ["mix", "fb"],
  chorus: ["mix", "depth"],
  tremolo: ["depth"],
  reverb: ["mix"],
};

export const FX_EQ_BAND_PARAM = /^band([1-9])\.(gain|hz)$/u;

export const FX_EQ_BAND_RANGES = { gain: [-24, 24], hz: [20, 20_000] } as const;

export const FX_CHAIN_BUSES = ["music", "drums", "fx", "room"] as const;

export const FX_BUS_PREFIX = "bus:";

export const FX_MASTER_TARGET = "master";

export const FX_LIMITS = Object.freeze({ maxSlots: 12, maxBands: 8, maxChains: 256 });

export const FX_DELAY_NOTES: Readonly<Record<string, string>> = {
  "1/2": "1/2",
  "1/4": "1/4",
  "1/4.": "1/4D",
  "1/4t": "1/4T",
  "1/8": "1/8",
  "1/8.": "1/8D",
  "1/8t": "1/8T",
  "1/16": "1/16",
  "1/16.": "1/16D",
  "1/16t": "1/16T",
};

export const FX_AIRWINDOWS: Readonly<Record<string, { readonly algorithm: string; readonly params: readonly string[] }>> = {
  totape9: { algorithm: "ToTape9", params: ["input", "tilt", "shape", "flutter", "flutspd", "bias", "headbmp", "headfrq", "output"] },
  tube2: { algorithm: "Tube2", params: ["input", "tube"] },
  galactic3: { algorithm: "Galactic3", params: ["replace", "brightns", "detune", "derez", "bigness", "drywet"] },
  fireamp: { algorithm: "FireAmp", params: ["gain", "tone", "output", "drywet"] },
  cabs2: { algorithm: "Cabs2", params: ["lowpass", "hipass"] },
  verbity2: { algorithm: "Verbity2", params: ["rmsize", "sustain", "mulch", "wetness"] },
  kcathedral5: { algorithm: "kCathedral5", params: ["regen", "derez", "filter", "earlyrf", "positin", "drywet"] },
  kplate140: { algorithm: "kPlate140", params: ["input", "regen", "derez", "predlay", "wetness"] },
  grindamp: { algorithm: "GrindAmp", params: ["gain", "tone", "output", "drywet"] },
  leadamp: { algorithm: "LeadAmp", params: ["gain", "tone", "output", "drywet"] },
  bassamp: { algorithm: "BassAmp", params: ["high", "dry", "dub", "sub"] },
  vibrato: { algorithm: "Vibrato", params: ["speed", "depth", "fmspeed", "fmdepth", "invwet"] },
  channel9: { algorithm: "Channel9", params: ["consoletype", "drive", "output"] },
};

export const FX_EQ_SHAPES = ["bell", "lowshelf", "highshelf", "lowcut", "highcut"] as const;

export const FX_EQ_DEFAULT_Q: Readonly<Record<(typeof FX_EQ_SHAPES)[number], number>> = { bell: 1, lowshelf: 0.71, highshelf: 0.71, lowcut: 0.71, highcut: 0.71 };

export const FX_LINE_HINT = "Write e.g. `fx lead = eq hp=90 250:-3:q1.2 10k:+2:highshelf | comp thr=-18 ratio=4 | delay 1/8. fb=0.3 mix=0.2`.";

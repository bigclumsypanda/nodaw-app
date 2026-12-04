import type { DrumLaneSpec, DrumMap } from "../Types/DrumLane";

export const DRUM_LANES: Readonly<Record<string, DrumLaneSpec>> = {
  k: { gm: 36, groove: "kick", substitutes: [] },
  s: { gm: 38, groove: "snare", substitutes: ["s:rim", "cl"] },
  "s:rim": { gm: 40, groove: "snare", substitutes: ["s"] },
  "s:side": { gm: 37, groove: "snare", substitutes: ["s:rim", "s"] },
  "s:ghost": { gm: 38, groove: "snare", substitutes: ["s"], playsAs: "s" },
  h: { gm: 42, groove: "hat", substitutes: ["p", "hh"] },
  hh: { gm: 46, groove: "hat", substitutes: ["o", "h"] },
  o: { gm: 46, groove: "hat", substitutes: ["hh", "h"] },
  p: { gm: 44, groove: "hat", substitutes: ["h"] },
  r: { gm: 51, groove: "hat", substitutes: ["rb", "c", "h"] },
  rb: { gm: 53, groove: "hat", substitutes: ["r", "cb"] },
  c: { gm: 49, groove: "hat", substitutes: ["c2", "sp", "ch", "r"] },
  c2: { gm: 57, groove: "hat", substitutes: ["c", "sp", "ch", "r"] },
  sp: { gm: 55, groove: "hat", substitutes: ["c", "c2", "ch"] },
  ch: { gm: 52, groove: "hat", substitutes: ["c2", "c", "sp"] },
  t1: { gm: 50, groove: "perc", substitutes: ["t2", "t3", "t4"] },
  t2: { gm: 47, groove: "perc", substitutes: ["t1", "t3", "t4"] },
  t3: { gm: 45, groove: "perc", substitutes: ["t4", "t2", "t1"] },
  t4: { gm: 41, groove: "perc", substitutes: ["t3", "t2", "t1"] },
  cl: { gm: 39, groove: "snare", substitutes: ["s:rim", "s"] },
  cb: { gm: 56, groove: "perc", substitutes: ["rb", "tb"] },
  sh: { gm: 70, groove: "hat", substitutes: ["tb", "h"] },
  tb: { gm: 54, groove: "hat", substitutes: ["sh", "h"] },
};

export const GM_DRUM_ALIASES: Readonly<Record<number, string>> = {
  35: "k",
  43: "t4",
  48: "t2",
  59: "r",
};

export const GM_DRUM_MAP: DrumMap = Object.fromEntries(Object.entries(DRUM_LANES).filter(([, spec]) => spec.playsAs === undefined).map(([lane, spec]) => [lane, { notes: [spec.gm] }]));

export const GHOST_VELOCITY_SCALE = 0.32;

export const DRUM_VELOCITY_KNEE = 100;

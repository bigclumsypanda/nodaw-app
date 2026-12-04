import type { FxSlotDef } from "@/Domain/Music/Score/Types/ScoreAst";

import type { MixEffectLibraryView } from "../Types/MixEffectLibraryView";

export const MIX_EFFECT_GROUPS: ReadonlyArray<{ readonly group: string; readonly kinds: readonly string[] }> = [
  { group: "eq", kinds: ["eq"] },
  { group: "dynamics", kinds: ["comp", "transient", "limit"] },
  { group: "colour", kinds: ["sat", "aw"] },
  { group: "modulation", kinds: ["chorus", "tremolo", "width"] },
  { group: "space", kinds: ["delay", "reverb"] },
];

export const MIX_EFFECT_LIBRARY_VIEWS: readonly MixEffectLibraryView[] = ["effects", "chains", "plugins"];

export const MIX_EFFECT_NEW_SLOTS: Readonly<Record<string, Partial<FxSlotDef>>> = {
  eq: { bands: [{ hz: 1000, gainDb: 0, q: 1, shape: "bell" }] },
  delay: { arg: "1/8" },
  reverb: { arg: "plate-dark" },
  aw: { arg: "totape9" },
};

export const MIX_EQ_VIEW = Object.freeze({ minHz: 20, maxHz: 20_000, rangeDb: 24, width: 560, height: 180, points: 160 });

export const MIX_EQ_WHEEL_COMMIT_MS = 400;

export const MIX_COMPRESSOR_VIEW = Object.freeze({ floorDb: -60, size: 140 });

export const MIX_EQ_SPECTRUM = Object.freeze({ floorDb: -84, fallDb: 1.2 });

export const FX_SLOT_SUMMARY_PARAMS: Readonly<Record<string, ReadonlyArray<readonly [string, string]>>> = {
  comp: [["thr", "thr"], ["ratio", "ratio"]],
  sat: [["drive", "drive"], ["mix", "mix"]],
  transient: [["attack", "attack"], ["sustain", "sustain"]],
  chorus: [["depth", "depth"], ["mix", "mix"]],
  tremolo: [["rate", "rate"], ["depth", "depth01"]],
  delay: [["fb", "fb"], ["mix", "mix"]],
  reverb: [["mix", "mix"]],
  limit: [["ceiling", "ceiling"]],
  width: [["width", "width"]],
  aw: [["mix", "mix"]],
};

export const MIX_EQ_BAND_COLORS = Object.freeze(["var(--chart-3)", "var(--chart-1)", "var(--chart-2)", "var(--chart-4)", "var(--chart-5)"]);

export const MIX_EQ_HZ_TICKS: readonly number[] = [20, 100, 1000, 10_000, 20_000];

export const MIX_EQ_GAIN_TICKS: readonly number[] = [-24, -12, 0, 12, 24];

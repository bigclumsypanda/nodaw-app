import type { ArticulationShape } from "../Types/ArticulationShape";

export const ARTICULATION_SHAPES = {
  staccato: { gate: 0.45, velocityAdd: 0, velocityScale: 1 },
  tenuto: { gate: 0.95, velocityAdd: 0, velocityScale: 1 },
  legato: { gate: 1, velocityAdd: 0, velocityScale: 1 },
  accent: { gate: 1, velocityAdd: 12, velocityScale: 1 },
  marcato: { gate: 0.75, velocityAdd: 20, velocityScale: 1 },
  mute: { gate: 0.35, velocityAdd: 0, velocityScale: 0.85 },
  ghost: { gate: 1, velocityAdd: 0, velocityScale: 0.45 },
} as const satisfies Record<string, ArticulationShape>;

export const ARTICULATION_SUFFIXES = { "^": "staccato", _: "tenuto" } as const;

export const LEGATO_OVERLAP_SECONDS = 0.008;

export const AUTO_ARTICULATION_ROLES: readonly string[] = ["lead", "bass"];

export const AUTO_STACCATO_MAX_BARS = 1 / 8;

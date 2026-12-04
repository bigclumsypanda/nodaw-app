import type { GrooveLaneShape, GrooveTemplate } from "../Types/GrooveTemplate";

const METRIC = [1, 0.72, 0.82, 0.72, 0.95, 0.72, 0.82, 0.72, 0.97, 0.72, 0.82, 0.72, 0.95, 0.72, 0.82, 0.72];
const ON_GRID = new Array<number>(16).fill(0);

const SWUNG_EIGHTHS = [0, 0, 0.667, 0, 0, 0, 0.667, 0, 0, 0, 0.667, 0, 0, 0, 0.667, 0];
const SWUNG_SIXTEENTHS = [0, 0.333, 0, 0.333, 0, 0.333, 0, 0.333, 0, 0.333, 0, 0.333, 0, 0.333, 0, 0.333];

const straight: GrooveLaneShape = { offsets: ON_GRID, velocity: METRIC };

export const HAND_GROOVES = {
  straight: { lanes: {}, fallback: straight },
  pushed: {
    lanes: {
      hat: { offsets: new Array<number>(16).fill(-0.08), velocity: METRIC },
      snare: { offsets: new Array<number>(16).fill(-0.04), velocity: METRIC },
    },
    fallback: straight,
  },
  swing8: { lanes: {}, fallback: { offsets: SWUNG_EIGHTHS, velocity: [1, 0.8, 0.85, 0.8, 0.94, 0.8, 0.85, 0.8, 0.97, 0.8, 0.85, 0.8, 0.94, 0.8, 0.85, 0.8] } },
  swing16: { lanes: {}, fallback: { offsets: SWUNG_SIXTEENTHS, velocity: [1, 0.78, 0.9, 0.78, 0.95, 0.78, 0.9, 0.78, 0.97, 0.78, 0.9, 0.78, 0.95, 0.78, 0.9, 0.78] } },
  shuffle: { lanes: {}, fallback: { offsets: SWUNG_EIGHTHS, velocity: [1, 0.8, 0.72, 0.8, 0.95, 0.8, 0.72, 0.8, 0.98, 0.8, 0.72, 0.8, 0.95, 0.8, 0.72, 0.8] } },
} as const satisfies Record<string, GrooveTemplate>;

export const FEEL_OFF = "off";

export const BASS_LAG_SIXTEENTHS = 0.08;

export const GROOVE_GRID_TOLERANCE = 0.25;

export const SWING_FEELS: Readonly<Record<string, number>> = { swing8: 1 / 3, swing16: 0, shuffle: 1 / 3 };

export const METER_ACCENTS = { downbeat: 1, beat: 0.92, eighth: 0.82, sixteenth: 0.72 };

export const SIXTEENTH_TICKS = 240;

export const ROLE_FEEL_DEFAULTS: Readonly<Record<string, { readonly feel: string; readonly amount: number }>> = {
  drums: { feel: "straight", amount: 0.5 },
  bass: { feel: "straight", amount: 0.5 },
  keys: { feel: "straight", amount: 0.5 },
  arp: { feel: "straight", amount: 0.5 },
  lead: { feel: "straight", amount: 0.3 },
};

export const HUMANIZE_SCALES = {
  barDriftTicks: 18,
  noteSigmaTicks: 8,
  chordSpreadTicks: 3,
  velocitySigma: 6,
};

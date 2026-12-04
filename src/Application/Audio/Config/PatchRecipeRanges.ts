export const PATCH_RECIPE_LIMITS = {
  maxNodes: 64,
  maxSources: 16,
  maxDelayFrames: 24_000,
  maxCost: 48,
} as const;

export type PatchRange = readonly [min: number, max: number];

export const PATCH_RANGES: Readonly<Record<string, Readonly<Record<string, PatchRange>>>> = {
  osc: { level: [0, 1.5], octave: [-3, 3], semitone: [-12, 12], fineCents: [-100, 100], pulseWidth: [0.05, 0.95] },
  noise: { level: [0, 1] },
  sample: { level: [0, 2], tuneCents: [-2_400, 2_400], startS: [0, 2] },
  filter: { cutoffHz: [20, 20_000], resonance: [0.5, 8] },
  gain: { level: [0, 2] },
  delay: { frames: [1, 24_000], mix: [0, 1], feedback: [0, 0.9] },
  mix: { level: [0, 1.5] },
  distortion: { drive: [0, 1], tone: [0, 1], mix: [0, 1] },
  chorus: { rateHz: [0.01, 10], depth: [0, 1], mix: [0, 1] },
  reverb: { room: [0, 1], damp: [0, 1], mix: [0, 1] },
  env: { attackS: [0, 30], decayS: [0, 30], sustain: [0, 1], releaseS: [0, 30], amount: [-12, 12] },
  lfo: { rateHz: [0.01, 20], amount: [-12, 12] },
  zzfx: {
    volume: [0, 5],
    randomness: [0, 2],
    frequency: [20, 20_000],
    attack: [0, 10],
    sustain: [0, 10],
    release: [0, 10],
    shape: [0, 4],
    shapeCurve: [0, 3],
    slide: [-1_000, 1_000],
    deltaSlide: [-1_000, 1_000],
    pitchJump: [-1_000, 1_000],
    pitchJumpTime: [0, 10],
    repeatTime: [0, 10],
    noise: [0, 2],
    modulation: [0, 2],
    bitCrush: [0, 32],
    delay: [0, 10],
    sustainVolume: [0, 1],
    decay: [0, 10],
    tremolo: [0, 1],
  },
};

export const PATCH_UNITS: Readonly<Record<string, string>> = {
  level: "",
  octave: " octaves",
  semitone: " semitones",
  fineCents: " cents",
  pulseWidth: "",
  cutoffHz: " Hz",
  resonance: "",
  frames: " frames",
  mix: "",
  feedback: "",
  attackS: " s",
  startS: " s",
  tuneCents: " cents",
  decayS: " s",
  sustain: "",
  releaseS: " s",
  rateHz: " Hz",
  amount: "",
};

export const PATCH_INTEGER_FIELDS: ReadonlySet<string> = new Set(["octave", "semitone", "frames", "shape"]);

export const PATCH_NODE_IDENTIFIER = /^[a-z0-9][a-z0-9._-]*$/u;

export const PATCH_MACRO_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/u;

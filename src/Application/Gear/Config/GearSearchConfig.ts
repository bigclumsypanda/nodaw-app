export const GEAR_TONE_WORDS: Readonly<Record<string, string>> = {
  clean: "clean",
  crunch: "crunch rock",
  overdrive: "overdrive drive rock",
  hi_gain: "high gain hi-gain metal distortion",
  fuzz: "fuzz",
};

// On NAM's 0..10 gain knob: at or above `high` reads as high gain, at or below `low` as clean.
export const GEAR_GAIN_WORDS = { high: 7, low: 3 } as const;

export const SCORE_LIMITS = {
  maxInputChars: 200_000,
  maxEvents: 100_000,
  maxDurationSec: 3_600,
  maxRepeat: 64,
  maxRefDepth: 4,
  maxSubdivDepth: 4,
  maxPatternSteps: 512,
  maxEditNotes: 8_192,
  maxPatternBars: 128,
  maxArpSlotsPerBar: 512,
  maxTotalBars: 100_000,
} as const;

export const REFERENCE_BAND_COUNT = 30;
export const REFERENCE_BAND_RANGE_DB: readonly [number, number] = [-80, 20];
export const REFERENCE_LUFS_RANGE: readonly [number, number] = [-60, 0];
export const REFERENCE_CREST_RANGE_DB: readonly [number, number] = [0, 40];
export const REFERENCE_LRA_RANGE_LU: readonly [number, number] = [0, 40];

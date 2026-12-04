export const TAKE_CLIP = {
  cutBar: 0.9,
  oddBar: 0.2,
  naturalRatio: [0.75, 1.5] as const,
  naturalSemitones: 5,
  fadeMs: 10,
  cleanMarginSeconds: 2,
  // The native side reads the take's own file by this stem name too.
  originalStem: "original",
} as const;

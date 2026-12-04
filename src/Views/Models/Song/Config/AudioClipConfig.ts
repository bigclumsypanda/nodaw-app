export const AUDIO_CLIP_WAVE = {
  points: 512,
  preparedPoints: 4096,
  scalePoints: 128,
  stripPoints: 1024,
  barStep: 4,
  barWidth: 2,
  minBar: 2,
} as const;

export const AUDIO_CLIP_PANEL = {
  stems: ["vocals", "drums", "bass", "other", "original"],
  semitones: [-12, -11, -10, -9, -8, -7, -6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
  maxFadeMs: 2_000,
  fadeTicks: [0, 250, 500, 1_000, 2_000],
  gainTicks: [-24, -12, -6, 0, 6, 12],
} as const;

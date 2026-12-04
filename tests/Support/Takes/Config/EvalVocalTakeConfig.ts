import type { SyntheticSection } from "../Types/SyntheticSection";

export const EVAL_VOCAL_VERSE: SyntheticSection = {
  bars: 8,
  chords: ["2:min", "10:maj", "5:maj", "0:maj"],
  timbre: 20,
  loudness: -19,
  vocalLoudness: -27,
  onsets: 3,
  lyrics: "",
  melody: [0, 2, 3, 2],
};
export const EVAL_VOCAL_CHORUS: SyntheticSection = {
  bars: 8,
  chords: ["10:maj", "5:maj", "0:maj", "2:min"],
  timbre: 60,
  loudness: -10,
  vocalLoudness: -13,
  onsets: 7,
  lyrics: "",
  melody: [7, 10, 12, 10],
};

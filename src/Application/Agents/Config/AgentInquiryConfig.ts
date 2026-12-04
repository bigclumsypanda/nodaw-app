export const AGENT_INQUIRY_LIMITS = {
  options: 3,
  parts: 6,
  candidates: 3,
  text: 300,
  label: 120,
  description: 300,
  bars: { default: 2, max: 4 },
  answer: 2000,
} as const;

export const SOUND_CANDIDATE_TAIL_MS = 1200;

export const SOUND_CANDIDATE_DEFAULT_HEADER = "song tempo=110 key=C:major meter=4/4 seed=1 gen=1";

export const SOUND_CANDIDATE_DEFAULT_CHORDS = "I | IV";

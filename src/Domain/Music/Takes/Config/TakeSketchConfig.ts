export const TAKE_SKETCH = {
  phraseBars: 4,
  sameMaterial: 0.86,
  vocalBar: 0.3,
  uncertainChord: 0.35,
  nonDiatonicPenalty: 0.15,
  secondChordShare: 0.35,
  maxLineBars: 16,
  minNoteSteps: 0.4,
  cardChars: 8000,
  cardLineChars: 1200,
  cardChordBars: 8,
  cardLyricWords: 12,
} as const;

export const TAKE_REGRID = {
  tempoTolerance: 0.08,
} as const;

export const TAKE_LYRIC_SECTIONS = {
  probeWords: 12,
  slackWords: 3,
  match: 0.5,
  minWords: 3,
  wordSeconds: 0.35,
  snapBars: 1.5,
  pickupShare: 0.65,
  unsungBars: 2,
  bleedDb: 6,
  minFound: 0.5,
} as const;

export const TAKE_BAR_WEIGHTS = {
  chroma: 1,
  chord: 1,
  timbre: 0.6,
  loudness: 0.4,
  vocals: 0.8,
  onsets: 0.3,
} as const;

export const TAKE_TRACK_MACROS: readonly string[] = [
  "macro {track}.level = sound.level range=-24..6 default=0",
  "macro {track}.space = send.space range=0..1 default=0.2",
];

export const TAKE_PLACEHOLDER_SOUNDS: Readonly<Record<string, string>> = {
  drums: "drum/kit-trap",
  bass: "synth/sub-bass",
  keys: "synth/e-piano",
  lead: "synth/saw-lead",
};

export const TAKE_TRACK_SPACE: Readonly<Record<string, number>> = { drums: 0.15, bass: 0.05, keys: 0.25, lead: 0.3 };

export const TAKE_CARD_LANGUAGES: Readonly<Record<string, string>> = {
  en: "English",
  ru: "Russian",
  uk: "Ukrainian",
  de: "German",
  fr: "French",
  es: "Spanish",
  it: "Italian",
  pt: "Portuguese",
  ja: "Japanese",
  ko: "Korean",
  zh: "Chinese",
  pl: "Polish",
};

export const TAKE_DRUM_MAIN_ORDER: readonly string[] = ["s", "k", "t1", "t3"];

export const TAKE_DRUM_HAT_ORDER: readonly string[] = ["c", "o", "r", "h"];

export const TAKE_BOUNDARY = { material: 0.6, vocals: 0.25, energy: 0.15, threshold: 0.33, energyRangeDb: 6 } as const;

export const TAKE_SAME_SECTION = { threshold: 0.72, lengthPenalty: 0.1 } as const;

export const TAKE_SILENT_BAR_DB = 12;

export const TAKE_PICKUP_COST = 0.03;

export const TAKE_MAX_SECTION_BARS = 16;

export const TAKE_TEXTURE = { sustainedSteps: 6, chordNotes: 2.2, busyOnsets: 6 } as const;

export const TAKE_LEAD = { sameOnsetSeconds: 0.04, minNotes: 8, monophonic: 0.6, wholePart: 0.85, sungBars: 2 } as const;

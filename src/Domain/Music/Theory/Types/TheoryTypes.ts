export type ResolvedChord = {
  readonly rootPc: number;
  readonly intervals: ReadonlyArray<number>;
  readonly bassPc: number | null;
};

export type ChordComposition = {
  readonly rootMidi: number;
  readonly tones: ReadonlyArray<number>;
};

export type PitchReference = { readonly space: "degree"; readonly degree: number; readonly alter: number; readonly octaveShift: number } | {
  readonly space: "chordTone";
  readonly ordinal: number;
  readonly octaveShift: number;
} | { readonly space: "absolute"; readonly midi: number };

export type DegreeOutcome = { readonly ok: true; readonly midi: number } | { readonly ok: false; readonly message: string; readonly hint: string };

export type VoicingName = "close" | "spread" | "drop2";

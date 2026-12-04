export type ParsedNoteToken = {
  readonly pitchTokens: ReadonlyArray<string>;
  readonly offsetTicks: number;
  readonly durationTicks: number;
  readonly velocity: number | null;
  readonly articulation: string | null;
  readonly technique: string | null;
};

export type ParsedNotes = {
  readonly notes: ReadonlyArray<ParsedNoteToken>;
  readonly barTicks: ReadonlyArray<number>;
  readonly errors: ReadonlyArray<{ message: string; hint: string }>;
};

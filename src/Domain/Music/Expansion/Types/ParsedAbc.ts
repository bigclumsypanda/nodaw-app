export type AbcToken = {
  readonly letter: string;
  readonly accidental: number | null;
  readonly octave: number;
  readonly lengthWhole: number;
};

export type ParsedAbc = {
  readonly tokens: ReadonlyArray<AbcToken>;
  readonly errors: ReadonlyArray<{ message: string; hint: string }>;
};

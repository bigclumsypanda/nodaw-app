export type TakeLetter = {
  readonly letter: number;
  readonly occurrences: readonly number[];
  readonly vocals: number;
  readonly energy: number;
  readonly lyricRepeat: number;
};

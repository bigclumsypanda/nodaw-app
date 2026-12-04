export type TakeBarChord = {
  readonly symbol: string;
  readonly tones: readonly number[];
  readonly second: string | null;
  readonly confidence: number;
};

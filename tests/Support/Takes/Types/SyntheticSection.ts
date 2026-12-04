export type SyntheticSection = {
  readonly bars: number;
  readonly chords: readonly string[];
  readonly timbre: number;
  readonly loudness: number;
  readonly barLoudness?: readonly number[];
  readonly vocalLoudness?: number;
  readonly onsets?: number;
  readonly lyrics: string | null;
  readonly melody?: readonly number[];
  readonly riff?: readonly number[];
};

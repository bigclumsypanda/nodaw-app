export type TakeVocalPlacement = {
  readonly sourceBeats: readonly number[];
  readonly targetBeats: readonly number[];
  readonly semitones: number;
  readonly key: { readonly tonic: number; readonly mode: string };
};

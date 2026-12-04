import type { TakeEnergy } from "./TakeEnergy";

export type TakeVocalStretch = {
  readonly label: string;
  readonly from: number;
  readonly to: number;
  readonly energy: TakeEnergy;
  readonly covered: number;
  readonly sungBars: number;
  readonly key: { readonly tonic: number; readonly mode: string };
  readonly source: { readonly bars: readonly (readonly [number, number])[]; readonly speed: number; readonly semitones: readonly number[] };
};

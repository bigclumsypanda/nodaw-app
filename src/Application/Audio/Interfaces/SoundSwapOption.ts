import type { SoundSwapSource } from "./SoundSwapSource";

export interface SoundSwapOption
{
  readonly id: string;
  readonly name: string;
  readonly source: SoundSwapSource;
  readonly pack: string | null;
  readonly family: string;
  readonly outOfRange: readonly [number, number] | null;
}

import type { VinylSource } from "../Types/VinylSource";

export interface ScratchDeckSource
{
  readonly source: VinylSource;
  readonly cueSeconds: number;
}

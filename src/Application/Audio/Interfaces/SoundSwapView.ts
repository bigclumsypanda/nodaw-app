import type { SoundSwapOption } from "./SoundSwapOption";

export interface SoundSwapView
{
  readonly kit: boolean;
  readonly similar: readonly SoundSwapOption[];
  readonly sameRole: readonly SoundSwapOption[];
}

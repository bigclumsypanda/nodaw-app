import type { RankedSoundCandidate } from "./RankedSoundCandidate";

export interface SoundChoicePage
{
  readonly candidates: readonly RankedSoundCandidate[];
  readonly total: number;
  readonly tiers: ReadonlyMap<string, number>;
  readonly folded: number;
  readonly page: number;
  readonly pages: number;
}

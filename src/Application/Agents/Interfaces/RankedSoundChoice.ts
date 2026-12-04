import type { RankedSoundCandidate } from "./RankedSoundCandidate";

export interface RankedSoundChoice
{
  readonly candidate: RankedSoundCandidate;
  readonly order: number;
}

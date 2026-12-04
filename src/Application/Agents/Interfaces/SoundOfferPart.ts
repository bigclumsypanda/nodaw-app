import type { SoundCandidateClip } from "./SoundCandidateClip";

export interface SoundOfferPart
{
  readonly part: string;
  readonly role: string;
  readonly bars: number;
  readonly clip: SoundCandidateClip;
  readonly candidates: readonly { readonly sound: string; readonly clip: SoundCandidateClip | null }[];
}

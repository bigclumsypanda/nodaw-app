import type { SoundCandidateClip } from "./SoundCandidateClip";

export interface SoundCandidateInput
{
  readonly header: string;
  readonly chords: string;
  readonly bars: number;
  readonly role: string;
  readonly sound: string;
  readonly clip: SoundCandidateClip;
}

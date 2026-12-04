import type { PluginAuditionSound } from "./PluginAuditionSound";
import type { SoundCandidateClip } from "./SoundCandidateClip";

export interface SoundCandidateRequest
{
  readonly header: string;
  readonly chords: string;
  readonly bars: number;
  readonly role: string;
  readonly sound: string;
  readonly clip: SoundCandidateClip;
  readonly plugin: PluginAuditionSound | null;
}

import type { AudioSnap } from "../Types/AudioSnap";
import type { SongAudioClip } from "../Types/SongAudioClip";

export interface AudioClipDragLimits
{
  readonly audio: SongAudioClip;
  readonly takeBars: number | null;
  readonly barSeconds: number | null;
  readonly length: number;
  readonly snap: AudioSnap;
}

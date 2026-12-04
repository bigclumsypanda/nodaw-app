import type { SoundTried } from "../Types/SoundTried";

export interface SoundAudition
{
  readonly playing: boolean;
  readonly listening: boolean;
  readonly tried: SoundTried | null;
  readonly toggleTry: (track: string, sound: string) => void;
  readonly keep: (track: string, sound: string) => void;
  readonly toggleListen: (track: string) => void;
  readonly finish: () => void;
}

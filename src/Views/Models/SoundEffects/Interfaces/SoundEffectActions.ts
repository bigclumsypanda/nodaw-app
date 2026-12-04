import type { SoundEffectView } from "../Types/SoundEffectView";

export interface SoundEffectActions
{
  readonly addToSong: (view: SoundEffectView, index: number) => void;
  readonly mention: (view: SoundEffectView, index: number) => void;
  readonly export: (view: SoundEffectView, format: "wav" | "mp3") => void;
  readonly keep: (view: SoundEffectView) => void;
  readonly remove: (view: SoundEffectView) => void;
}

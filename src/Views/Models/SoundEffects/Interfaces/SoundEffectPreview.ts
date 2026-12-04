import type { SoundEffectView } from "../Types/SoundEffectView";

export interface SoundEffectPreview
{
  readonly playing: { readonly name: string; readonly index: number } | null;
  readonly play: (view: SoundEffectView, index: number) => void;
  readonly stop: () => void;
}

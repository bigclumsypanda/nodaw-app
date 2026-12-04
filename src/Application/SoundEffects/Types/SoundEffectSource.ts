import type { SoundEffectClip } from "../Interfaces/SoundEffectClip";

export type SoundEffectSource = { readonly kind: "recipe"; readonly recipe: string; readonly seed: number; readonly count: number } | {
  readonly kind: "generated";
  readonly clips: readonly SoundEffectClip[];
};

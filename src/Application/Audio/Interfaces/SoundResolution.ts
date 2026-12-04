import type { SoundPreset } from "./SoundPreset";
import type { SoundSubstitution } from "./SoundSubstitution";

export interface SoundResolution
{
  readonly preset: SoundPreset;
  readonly substitution: SoundSubstitution | null;
}

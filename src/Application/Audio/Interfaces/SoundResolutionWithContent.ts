import type { SoundPreset } from "@/Application/Audio/Interfaces/SoundPreset";
import type { SoundSubstitution } from "@/Application/Audio/Interfaces/SoundSubstitution";
import type { ContentInventoryEntry } from "@/Domain/Project/Interfaces/ContentInventory";

export interface SoundResolutionWithContent
{
  readonly preset: SoundPreset;
  readonly substitution: SoundSubstitution | null;
  readonly dependency: ContentInventoryEntry | null;
  readonly gainDb: number;
  readonly path: string | null;
}

import type { SoundGenerationPort } from "@/Application/Ports/Interfaces/SoundGenerationPort";
import type { SoundEffectLibrary } from "@/Application/SoundEffects/Models/SoundEffectLibrary";

export interface SoundEffectMakerProps
{
  readonly library: SoundEffectLibrary;
  readonly generation?: SoundGenerationPort;
  readonly taken: () => ReadonlySet<string>;
  readonly onOpenContent: () => void;
}

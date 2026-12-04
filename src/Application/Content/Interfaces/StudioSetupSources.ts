import type { ContentIndexPack } from "@/Application/Ports/Interfaces/ContentIndex";
import type { FreePluginEntry } from "@/Application/Ports/Interfaces/FreePluginEntry";

export interface StudioSetupSources
{
  readonly packs: readonly ContentIndexPack[];
  readonly plugins: readonly FreePluginEntry[];
}

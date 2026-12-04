import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";
import type { GearItem } from "@/Application/Gear/Interfaces/GearItem";
import type { PluginIndex } from "@/Application/Plugins/Models/PluginIndex";
import type { ProjectPluginSound } from "@/Domain/Project/Types/ProjectPluginSound";

export interface SoundShelvesInput
{
  readonly content: ContentLookup;
  readonly plugins: PluginIndex | null;
  readonly projectSounds: readonly ProjectPluginSound[];
  readonly gear?: readonly GearItem[];
}

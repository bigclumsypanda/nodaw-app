import type { SearchableSound } from "@/Application/Audio/Interfaces/SearchableSound";
import type { SoundQualityTier } from "@/Application/Audio/Interfaces/SoundQualityTier";

import type { PluginPresetMatch } from "./PluginPresetMatch";
import type { SoundPresetEntryData } from "./SoundPresetEntryData";

export interface RankedSoundCandidate extends SearchableSound
{
  readonly tier: SoundQualityTier;
  readonly entry: SoundPresetEntryData | PluginPresetMatch;
}

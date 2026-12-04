import { USER_PACK_PREFIX } from "@/Application/Content/Config/UserLibraryConfig";

import { ACOUSTIC_QUALITY_ORDER, ELECTRONIC_QUALITY_ORDER } from "../Config/SoundQualityOrder";
import { GM_TIER } from "../Config/SoundTiers";
import type { SoundPreset } from "../Interfaces/SoundPreset";
import type { SoundQualityTier } from "../Interfaces/SoundQualityTier";
import type { SoundRequest } from "../Interfaces/SoundRequest";

export class SoundQualityRanks
{
  static rank(tier: SoundQualityTier, request: Pick<SoundRequest, "electronic">): number
  {
    return request.electronic ? ELECTRONIC_QUALITY_ORDER[tier] : ACOUSTIC_QUALITY_ORDER[tier];
  }

  static ofPreset(preset: SoundPreset): SoundQualityTier
  {
    if (preset.tier === GM_TIER) {
      return preset.tags.includes("electronic") ? "gm-synth" : "gm";
    }

    if (preset.requires !== undefined) {
      return preset.requires.packId.startsWith(USER_PACK_PREFIX) ? "user" : "recording";
    }

    return preset.tags.includes("modelled") ? "modelled" : "synth";
  }
}

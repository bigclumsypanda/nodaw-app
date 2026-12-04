import type { SoundPreset } from "@/Application/Audio/Interfaces/SoundPreset";
import { USER_PACK_PREFIX } from "@/Application/Content/Config/UserLibraryConfig";
import { MACRO_TARGETS } from "@/Domain/Transactions/Config/MacroTargets";

import type { SoundPresetEntryData } from "../Interfaces/SoundPresetEntryData";

export class SoundPresetEntry
{
  static of(preset: SoundPreset): SoundPresetEntryData
  {
    return {
      id: preset.id,
      source: preset.requires === undefined ? ("synth" as const) : ("sampled" as const),
      tier: SoundPresetEntry.tier(preset),
      pack: preset.requires?.packId ?? null,
      ...(preset.drumMap === undefined ? {} : { lanes: Object.keys(preset.drumMap) }),
      ...(preset.articulations === undefined ? {} : { articulations: Object.keys(preset.articulations.forms), defaultArticulation: preset.articulations.defaultName }),
      ...(preset.chain === undefined ? {} : { chain: preset.chain }),
      ...(preset.playableRange === undefined ? {} : { playableRange: preset.playableRange }),
      ...(preset.tuning === undefined ? {} : { tuning: preset.tuning }),
      ...(preset.sample === undefined ? {} : { oneShot: true as const }),
      roles: preset.roles,
      tags: preset.tags,
      description: preset.description,
      macros: Object.entries(preset.macros).filter(([, binding]) => MACRO_TARGETS.has(binding.target)).map(([name, binding]) => ({ name, target: binding.target })),
    };
  }

  private static tier(preset: SoundPreset): string
  {
    if (preset.tier !== undefined) {
      return preset.tier;
    }

    if (preset.requires !== undefined) {
      return preset.requires.packId.startsWith(USER_PACK_PREFIX) ? "user" : "recording";
    }

    return preset.tags.includes("modelled") ? "modelled" : "synth";
  }
}

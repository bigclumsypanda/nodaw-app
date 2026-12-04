import type { SoundPreset } from "@/Application/Audio/Interfaces/SoundPreset";

import { PRESET_REVIEW_HEAD, PRESET_REVIEW_PHRASES } from "./Config/PresetReviewConfig";

export class PresetReviewSongs
{
  static reviewed(presets: readonly SoundPreset[]): SoundPreset[]
  {
    return presets.filter((preset) => preset.requires === undefined && !preset.id.startsWith("sfx/"));
  }

  static role(preset: SoundPreset): string
  {
    return preset.roles[0] ?? "pad";
  }

  static fileName(preset: SoundPreset): string
  {
    return preset.id.replace(/[^a-z0-9]+/gu, "-");
  }

  static score(preset: SoundPreset): string
  {
    const role = PresetReviewSongs.role(preset);
    const phrase = PRESET_REVIEW_PHRASES[role] ?? PRESET_REVIEW_PHRASES["pad"]!;

    return [`# preset review: ${preset.id}`, ...PRESET_REVIEW_HEAD, `track t sound=${preset.id} role=${role}`, phrase, "master target=streaming", ""].join("\n");
  }
}

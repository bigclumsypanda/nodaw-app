import type { ProjectPluginPresetOrigin } from "@/Domain/Project/Types/ProjectPluginSound";

import type { IndexedPreset } from "../Interfaces/IndexedPreset";

export class PresetOrigin
{
  static of(preset: Pick<IndexedPreset, "location" | "loadKey">): ProjectPluginPresetOrigin | null
  {
    if (preset.location === null && preset.loadKey === null) {
      return null;
    }

    return { file: preset.location, key: preset.loadKey };
  }
}

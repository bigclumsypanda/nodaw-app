import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import { DxRecipeParser } from "@/Application/Audio/Models/DxRecipeParser";
import type { DxParams } from "@/Application/Audio/Types/DxParams";

import type { SoundDrawerView } from "../Types/SoundDrawerView";
import type { SoundFmView } from "../Types/SoundFmView";

export class SoundFmModel
{
  static build(view: SoundDrawerView): SoundFmView | null
  {
    const editor = view.editor;

    if ((editor.kind === "patch" || editor.kind === "project") && DxRecipeParser.isRecipe(editor.text)) {
      const parsed = DxRecipeParser.parse(editor.text);

      return parsed.ok ? { params: parsed.params, gainDb: parsed.gainDb, source: editor.kind } : null;
    }

    const preset = view.kind === "preset" ? SoundPresetCatalog.presets.find((candidate) => candidate.id === view.sound) : undefined;

    return preset?.instrument.kind === "dx" ? { params: structuredClone(preset.instrument.params as DxParams), gainDb: preset.instrument.gainDb, source: "preset" } : null;
  }
}

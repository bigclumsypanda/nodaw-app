import type { SoundPreset } from "@/Application/Audio/Interfaces/SoundPreset";

import { PatchTextParser } from "../Models/PatchTextParser";
import { SFX_RECIPES } from "./SfxRecipesData";
import { LEVEL, patchPreset } from "./SoundPresetsCommonData";

function sfxPreset(recipe: (typeof SFX_RECIPES)[number]): SoundPreset
{
  const parsed = PatchTextParser.parse(recipe.text);

  if (!parsed.ok) {
    throw new Error(`sfx preset \`${recipe.id}\` does not parse: ${parsed.error}`);
  }

  return patchPreset(`sfx/${recipe.id}`, ["fx"], recipe.tags, recipe.description, parsed.nodes, { level: LEVEL });
}

export const SFX_PRESETS: readonly SoundPreset[] = SFX_RECIPES.map(sfxPreset);

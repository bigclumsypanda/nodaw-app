import type { SoundRecipeCompilation } from "@/Application/Audio/Interfaces/SoundRecipeCompilation";

import { DX_RECIPE_MACROS } from "../Config/SoundPresetsDxData";
import { DxRecipeParser } from "./DxRecipeParser";
import { PatchTextParser } from "./PatchTextParser";
import { SoundMacroMapper } from "./SoundMacroMapper";

export class SoundRecipeCompiler
{
  static compile(text: string): SoundRecipeCompilation
  {
    if (DxRecipeParser.isRecipe(text)) {
      const parsed = DxRecipeParser.parse(text);

      return parsed.ok ? { ok: true, instrument: { kind: "dx", gainDb: parsed.gainDb, params: parsed.params }, macros: { macros: DX_RECIPE_MACROS } } : parsed;
    }

    const parsed = PatchTextParser.parse(text);

    if (!parsed.ok) {
      return parsed;
    }

    // `macros` and `varies` are compiler-side declarations and must never change the plan hash.
    return { ok: true, instrument: { kind: "patch", gainDb: 0, params: { nodes: parsed.nodes } }, macros: SoundMacroMapper.tableFor(parsed.macros) };
  }
}

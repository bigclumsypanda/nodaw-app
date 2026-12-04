import type { MacroDef, MixEntry } from "@/Domain/Music/Score/Types/ScoreAst";
import { MIX_RANGES } from "@/Domain/Transactions/Config/MixRanges";

import { ADDITIVE_MIX_MACRO_PARAMS, MIX_MACRO_PARAMS } from "../Config/MixMacroConfig";
import { FxMacroValues } from "./FxMacroValues";

export class MixMacroValues
{
  static apply(track: string, mix: MixEntry | undefined, macros: readonly MacroDef[]): MixEntry | undefined
  {
    const params: Record<string, string | number> = { ...mix?.params };
    let moved = false;

    for (const macro of macros) {
      const param = MIX_MACRO_PARAMS[macro.target];
      const value = FxMacroValues.value(macro);

      if (param === undefined || value === null) {
        continue;
      }

      params[param] = MixMacroValues.bounded(param, MixMacroValues.combined(param, params[param], value));
      moved = true;
    }

    return moved ? { track, params } : mix;
  }

  private static combined(param: string, current: string | number | undefined, value: number): number
  {
    if (ADDITIVE_MIX_MACRO_PARAMS.has(param) && typeof current === "number") {
      return current + value;
    }

    return value;
  }

  private static bounded(param: string, value: number): number
  {
    const range = MIX_RANGES[param];

    if (range === undefined) {
      return value;
    }

    return Math.min(Math.max(value, range[0]), range[1]);
  }
}

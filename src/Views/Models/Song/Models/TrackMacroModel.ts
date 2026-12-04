import type { MacroBinding } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import { MacroValueMath } from "@/Domain/Music/Score/Models/MacroValueMath";
import type { MacroDef, Score } from "@/Domain/Music/Score/Types/ScoreAst";

import type { TrackMacroView } from "../Types/TrackMacroView";

export class TrackMacroModel
{
  static list(score: Score, bindings: readonly MacroBinding[], track: string | null): readonly TrackMacroView[]
  {
    if (track === null) {
      return [];
    }

    const activeByName = new Map(bindings.filter((binding) => binding.track === track).map((binding) => [binding.name, binding.active]));

    return score.macros.filter((macro) => macro.track === track).map((macro) => TrackMacroModel.view(macro, activeByName));
  }

  private static view(macro: MacroDef, activeByName: ReadonlyMap<string, boolean>): TrackMacroView
  {
    return {
      key: `macro:${macro.track}.${macro.name}`,
      name: macro.name,
      target: macro.target,
      range: macro.range,
      value01: MacroValueMath.normalize(macro),
      display: MacroValueMath.display(macro),
      format: (value01: number) => MacroValueMath.denormalize(macro, value01),
      active: activeByName.get(macro.name) ?? true,
    };
  }
}

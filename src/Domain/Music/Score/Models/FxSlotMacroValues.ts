import type { Score } from "../Types/ScoreAst";
import { FxParamTarget } from "./FxParamTarget";
import { MacroValue } from "./MacroValue";

export class FxSlotMacroValues
{
  static of(score: Pick<Score, "effects" | "macros">, owner: string, slot: number): Map<number, number>
  {
    const chain = score.effects.find((entry) => entry.target === owner);
    const values = new Map<number, number>();

    for (const macro of score.macros) {
      const address = macro.track === owner && FxParamTarget.is(macro.target) ? FxParamTarget.resolve(macro.target, chain) : null;
      const value = MacroValue.of(macro);

      if (address !== null && typeof address !== "string" && address.index === slot && address.pluginParam !== null && value !== null) {
        values.set(address.pluginParam, value);
      }
    }

    return values;
  }
}

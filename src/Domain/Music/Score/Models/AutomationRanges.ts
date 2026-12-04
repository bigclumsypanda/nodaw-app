import { AUTOMATION_MACRO_NAME, AUTOMATION_TARGET_RANGES } from "../Config/AutomationTargets";
import type { Score } from "../Types/ScoreAst";
import { FxParamTarget } from "./FxParamTarget";

export class AutomationRanges
{
  static isMacro(target: string): boolean
  {
    return AUTOMATION_TARGET_RANGES[target] === undefined && !FxParamTarget.is(target) && AUTOMATION_MACRO_NAME.test(target);
  }

  static of(score: Pick<Score, "effects">, track: string, target: string): readonly [number, number]
  {
    const fixed = AUTOMATION_TARGET_RANGES[target];

    if (fixed !== undefined) {
      return fixed;
    }

    const address = FxParamTarget.resolve(target, score.effects.find((chain) => chain.target === track));

    return typeof address === "string" ? [0, 1] : address.range;
  }
}

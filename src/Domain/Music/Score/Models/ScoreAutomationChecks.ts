import { AUTOMATION_LINE_HINT, AUTOMATION_MACRO_BINDINGS } from "../../Score/Config/AutomationTargets";
import { ScoreLineReader } from "../../Score/Models/ScoreLineReader";
import type { AutomationDef, FxChainDef, MacroDef, ScoreDiagnostic } from "../../Score/Types/ScoreAst";
import { AutomationRanges } from "./AutomationRanges";
import { FxParamTarget } from "./FxParamTarget";

export class ScoreAutomationChecks
{
  static check(lanes: readonly AutomationDef[], chains: readonly FxChainDef[], macros: readonly MacroDef[], diagnostics: ScoreDiagnostic[]): void
  {
    for (const lane of lanes.filter((candidate) => AutomationRanges.isMacro(candidate.target))) {
      const message = ScoreAutomationChecks.macroProblem(lane, macros);

      if (message !== null) {
        diagnostics.push(ScoreLineReader.fail(lane.line, 1, "syntax", message, AUTOMATION_LINE_HINT));
      }
    }

    for (const lane of lanes.filter((candidate) => FxParamTarget.is(candidate.target))) {
      const address = FxParamTarget.resolve(lane.target, chains.find((chain) => chain.target === lane.track));

      const fail = (message: string): void => {
        diagnostics.push(ScoreLineReader.fail(lane.line, 1, "syntax", message, AUTOMATION_LINE_HINT));
      };

      if (typeof address === "string") {
        fail(address);
        continue;
      }

      const [low, high] = address.range;
      const outside = lane.points.find((point) => point.value < low || point.value > high);

      if (outside !== undefined) {
        fail(`\`${lane.target}\` values lie within ${low}..${high}; got ${outside.value}.`);
      }
    }
  }

  private static macroProblem(lane: AutomationDef, macros: readonly MacroDef[]): string | null
  {
    const macro = macros.find((candidate) => candidate.track === lane.track && candidate.name === lane.target);

    if (macro === undefined) {
      const near = macros.find((candidate) => candidate.track === lane.track && candidate.name.toLowerCase() === lane.target.toLowerCase());

      return `\`${lane.track}\` has no macro \`${lane.target}\` to automate${near === undefined ? "" : ` (it has \`${near.name}\`)`}.`;
    }

    if (AUTOMATION_MACRO_BINDINGS.includes(macro.target) || FxParamTarget.is(macro.target)) {
      return null;
    }

    return `Macro \`${lane.track}.${lane.target}\` moves \`${macro.target}\`; a lane follows a macro on ${AUTOMATION_MACRO_BINDINGS.join(", ")} or an effect parameter.`;
  }
}

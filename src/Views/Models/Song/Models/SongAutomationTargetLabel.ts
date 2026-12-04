import { AutomationRanges } from "@/Domain/Music/Score/Models/AutomationRanges";
import { FxChainTarget } from "@/Domain/Music/Score/Models/FxChainTarget";
import { FxParamTarget } from "@/Domain/Music/Score/Models/FxParamTarget";

import { MacroLabel } from "@/Views/Models/Song/Models/MacroLabel";

export class SongAutomationTargetLabel
{
  static of(target: string, pluginName: string | null = null): { readonly key: string; readonly values: Readonly<Record<string, string>> }
  {
    const effect = FxParamTarget.parse(target);

    if (effect !== null) {
      return { key: "bootstrap.boardAutomationEffect", values: { slot: effect.slot, param: pluginName ?? effect.param } };
    }

    if (AutomationRanges.isMacro(target)) {
      return { key: "bootstrap.boardAutomationMacro", values: { name: MacroLabel.of(target) } };
    }

    return { key: `bootstrap.boardAutomationTargets.${target}`, values: {} };
  }

  static owner(owner: string): { readonly key: string; readonly values: Readonly<Record<string, string>> } | null
  {
    const target = FxChainTarget.of(owner);

    if (target?.kind === "master") {
      return { key: "bootstrap.boardAutomationOwnerMaster", values: {} };
    }

    return target?.kind === "bus" ? { key: "bootstrap.boardAutomationOwnerBus", values: { bus: target.bus } } : null;
  }
}

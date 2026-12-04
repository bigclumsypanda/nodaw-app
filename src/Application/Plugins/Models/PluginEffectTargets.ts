import type { PluginParamInfo } from "@/Application/Ports/Interfaces/PluginScanReport";
import { FxParamTarget } from "@/Domain/Music/Score/Models/FxParamTarget";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

import { PluginControls } from "./PluginControls";
import type { PluginIndex } from "./PluginIndex";

export class PluginEffectTargets
{
  static readonly MAX = 12;

  static of(score: Pick<Score, "effects" | "plugins">, owner: string, index: PluginIndex): Array<{ readonly target: string; readonly name: string }>
  {
    const chain = score.effects.find((entry) => entry.target === owner);

    return (chain?.slots ?? []).flatMap((slot, at) => {
      const alias = FxParamTarget.alias(slot);
      const plugin = index.plugin(score.plugins.find((entry) => entry.slug === alias)?.id ?? "");

      if (alias === null || plugin === undefined || FxParamTarget.slot(chain, alias) !== at) {
        return [];
      }

      const controls = PluginControls.ordered(plugin.params, [], new Map()).filter((control) => control.main);

      return controls.slice(0, PluginEffectTargets.MAX).map((control) => ({ target: `fx.${alias}.param:${control.id}`, name: control.name }));
    });
  }

  static name(score: Pick<Score, "effects" | "plugins">, owner: string, target: string, index: PluginIndex): string | null
  {
    return PluginEffectTargets.param(score, owner, target, index)?.name ?? null;
  }

  static range(score: Pick<Score, "effects" | "plugins">, owner: string, target: string, index: PluginIndex): { readonly range: readonly [number, number]; readonly value: number } | null
  {
    const param = PluginEffectTargets.param(score, owner, target, index);

    return param === undefined || param.max <= param.min ? null : { range: [param.min, param.max], value: param.value };
  }

  static param(score: Pick<Score, "effects" | "plugins">, owner: string, target: string, index: PluginIndex): PluginParamInfo | undefined
  {
    const address = FxParamTarget.is(target) ? FxParamTarget.resolve(target, score.effects.find((entry) => entry.target === owner)) : null;

    if (address === null || typeof address === "string" || address.pluginParam === null) {
      return undefined;
    }

    const alias = FxParamTarget.alias(address.slot);
    const plugin = index.plugin(score.plugins.find((entry) => entry.slug === alias)?.id ?? "");

    return plugin?.params.find((param) => param.id === address.pluginParam);
  }
}

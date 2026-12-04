import { useMemo } from "react";

import { PluginEffectTargets } from "@/Application/Plugins/Models/PluginEffectTargets";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";
import type { SongPluginParamLookup } from "@/Views/Models/Song/Types/SongPluginParamLookup";
import { usePlugins } from "@/Views/Providers/Plugins/plugins-context";

export function usePluginParamLookup(score: Score): SongPluginParamLookup
{
  const index = usePlugins()?.services.index ?? null;

  return useMemo<SongPluginParamLookup>(() => (track, target) => (index === null ? null : PluginEffectTargets.range(score, track, target, index)), [index, score]);
}

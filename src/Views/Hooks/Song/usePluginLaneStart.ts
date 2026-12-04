import { useMemo } from "react";

import { PluginLaneStart } from "@/Application/Plugins/Models/PluginLaneStart";
import type { SongPluginLaneStart } from "@/Views/Models/Song/Types/SongPluginLaneStart";
import { usePlugins } from "@/Views/Providers/Plugins/plugins-context";

export function usePluginLaneStart(): SongPluginLaneStart
{
  const parameters = usePlugins()?.services.parameters ?? null;

  return useMemo<SongPluginLaneStart>(() => {
    const start = parameters === null ? null : new PluginLaneStart(parameters);

    return (score, track, target) => start?.value(score, track, target) ?? Promise.resolve(null);
  }, [parameters]);
}

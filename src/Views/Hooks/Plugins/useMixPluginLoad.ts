import { useCallback, useSyncExternalStore } from "react";

import { PluginNodes } from "@/Application/Audio/Models/PluginNodes";
import { FxChainTarget } from "@/Domain/Music/Score/Models/FxChainTarget";
import { usePlugins } from "@/Views/Providers/Plugins/plugins-context";

export function useMixPluginLoad(): ReadonlyArray<readonly [string, number]>
{
  const telemetry = usePlugins()?.services.telemetry ?? null;

  const signature = useSyncExternalStore(useCallback((listener: () => void) => telemetry?.subscribe(listener) ?? (() => undefined), [telemetry]), () => {
    const byChain = new Map<string, number>();

    for (const entry of telemetry?.all() ?? []) {
      const target = entry.node === null ? undefined : PluginNodes.parse(entry.node)?.target;

      if (target !== undefined && FxChainTarget.of(target)?.kind !== "track") {
        byChain.set(target, (byChain.get(target) ?? 0) + entry.cpuPercent);
      }
    }

    return JSON.stringify([...byChain].map(([target, cpu]) => [target, Math.round(cpu)]));
  });

  return JSON.parse(signature) as Array<[string, number]>;
}

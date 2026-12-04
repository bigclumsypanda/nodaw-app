import { useCallback, useSyncExternalStore } from "react";

import type { PluginServices } from "@/Application/Plugins/Interfaces/PluginServices";

export function useLoadingPlugins(services: PluginServices | null): readonly string[]
{
  const subscribe = useCallback((listener: () => void) => services?.telemetry.subscribe(listener) ?? (() => undefined), [services]);
  const key = useSyncExternalStore(subscribe, () => services?.telemetry.loading().join("\n") ?? "");

  return key === "" ? [] : key.split("\n").map((id) => services?.index.plugin(id)?.name ?? id);
}

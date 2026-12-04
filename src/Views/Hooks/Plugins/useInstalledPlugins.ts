import { useCallback, useSyncExternalStore } from "react";

import type { InstalledPlugin } from "@/Application/Ports/Interfaces/InstalledPlugin";
import { usePlugins } from "@/Views/Providers/Plugins/plugins-context";

export function useInstalledPlugins(): ReadonlyMap<string, InstalledPlugin> | null
{
  const catalog = usePlugins()?.services.catalog ?? null;

  return useSyncExternalStore(useCallback((listener: () => void) => catalog?.subscribe(listener) ?? (() => undefined), [catalog]), () => catalog?.installed() ?? null);
}

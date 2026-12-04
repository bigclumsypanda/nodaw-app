import { useSyncExternalStore } from "react";

import type { PluginManagerSnapshot } from "@/Application/Plugins/Interfaces/PluginManagerSnapshot";
import type { PluginManager } from "@/Application/Plugins/Models/PluginManager";

export function usePluginManagerSnapshot(manager: PluginManager): PluginManagerSnapshot
{
  return useSyncExternalStore((listener) => manager.subscribe(listener), () => manager.snapshot());
}

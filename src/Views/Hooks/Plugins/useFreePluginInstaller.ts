import { useEffect, useSyncExternalStore } from "react";

import type { FreePluginInstallerSnapshot } from "@/Application/Plugins/Interfaces/FreePluginInstallerSnapshot";
import type { FreePluginInstaller } from "@/Application/Plugins/Models/FreePluginInstaller";

export function useFreePluginInstaller(installer: FreePluginInstaller): FreePluginInstallerSnapshot
{
  useEffect(() => {
    installer.load().catch((error: unknown) => console.warn("[nodaw] plugin install catalog", error));
  }, [installer]);

  return useSyncExternalStore((listener) => installer.subscribe(listener), () => installer.snapshot());
}

import type { InstalledPlugin } from "@/Application/Ports/Interfaces/InstalledPlugin";

export interface PluginTrackActions
{
  readonly installed: () => ReadonlyMap<string, InstalledPlugin>;
  readonly freeze: (track: string) => Promise<void>;
  readonly unfreeze: (track: string) => void;
}

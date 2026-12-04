import type { InstalledPlugin } from "@/Application/Ports/Interfaces/InstalledPlugin";
import type { ProjectFrozenStem } from "@/Domain/Project/Types/ProjectFrozenStem";
import type { ProjectPluginLock } from "@/Domain/Project/Types/ProjectPluginLock";
import type { ProjectPluginSound } from "@/Domain/Project/Types/ProjectPluginSound";

export interface PluginCompileSources
{
  readonly installed: ReadonlyMap<string, InstalledPlugin>;
  readonly sounds: readonly ProjectPluginSound[];
  readonly frozen: readonly ProjectFrozenStem[];
  readonly locks: readonly ProjectPluginLock[];
}

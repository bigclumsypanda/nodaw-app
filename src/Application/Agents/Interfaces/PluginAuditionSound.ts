import type { InstalledPlugin } from "@/Application/Ports/Interfaces/InstalledPlugin";
import type { ProjectPluginSound } from "@/Domain/Project/Types/ProjectPluginSound";

export interface PluginAuditionSound
{
  readonly sound: ProjectPluginSound;
  readonly installed: ReadonlyMap<string, InstalledPlugin>;
  readonly name: string;
  readonly origin: string;
}

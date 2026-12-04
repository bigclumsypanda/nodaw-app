import type { PluginCompileSources } from "@/Application/Audio/Interfaces/PluginCompileSources";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";
import type { ProjectSong } from "@/Domain/Project/Interfaces/ProjectSong";

import type { PluginCatalog } from "./PluginCatalog";

export class PluginSourcesBuilder
{
  static of(project: ProjectFile | null, song: ProjectSong | null, catalog: PluginCatalog | null): PluginCompileSources
  {
    return {
      installed: catalog?.installed() ?? new Map(),
      sounds: project?.pluginSounds ?? [],
      frozen: song?.frozen ?? [],
      locks: project?.plugins ?? [],
    };
  }
}

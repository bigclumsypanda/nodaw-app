import type { InstalledPlugin } from "@/Application/Ports/Interfaces/InstalledPlugin";
import { ScoreParseMemo } from "@/Application/Songs/Models/ScoreParseMemo";
import { ScorePluginUse } from "@/Domain/Music/Score/Models/ScorePluginUse";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";
import type { ProjectPluginLock } from "@/Domain/Project/Types/ProjectPluginLock";

export class ProjectPluginLocks
{
  private installed: () => ReadonlyMap<string, InstalledPlugin> = () => new Map();

  setProvider(provider: () => ReadonlyMap<string, InstalledPlugin>): void
  {
    this.installed = provider;
  }

  reconcile(project: ProjectFile): ProjectFile
  {
    const used = new Set(project.songs.flatMap((song) => ScorePluginUse.pluginIds(ScoreParseMemo.parse(song.score))));
    const installed = this.installed();

    const locks: ProjectPluginLock[] = [...used].sort().flatMap((id) => {
      const plugin = installed.get(id);

      if (plugin !== undefined) {
        return [{ id, version: plugin.version, vendor: plugin.vendor, name: plugin.name, format: plugin.format }];
      }

      return project.plugins.filter((lock) => lock.id === id);
    });

    if (JSON.stringify(locks) === JSON.stringify(project.plugins)) {
      return project;
    }

    return { ...project, plugins: locks };
  }
}

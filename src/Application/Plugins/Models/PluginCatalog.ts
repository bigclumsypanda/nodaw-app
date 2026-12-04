import type { InstalledPlugin } from "@/Application/Ports/Interfaces/InstalledPlugin";

export class PluginCatalog
{
  private plugins = new Map<string, InstalledPlugin>();
  private readonly listeners = new Set<() => void>();

  replace(installed: readonly InstalledPlugin[]): void
  {
    this.plugins = new Map(installed.map((plugin) => [plugin.id, plugin]));

    for (const listener of this.listeners) {
      listener();
    }
  }

  installed(): ReadonlyMap<string, InstalledPlugin>
  {
    return this.plugins;
  }

  subscribe(listener: () => void): () => void
  {
    this.listeners.add(listener);

    return () => this.listeners.delete(listener);
  }
}

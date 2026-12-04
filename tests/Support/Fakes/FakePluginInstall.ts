import type { FreePluginEntry } from "@/Application/Ports/Interfaces/FreePluginEntry";
import type { InstalledPluginRecord } from "@/Application/Ports/Interfaces/InstalledPluginRecord";
import type { PluginInstallPort } from "@/Application/Ports/Interfaces/PluginInstallPort";

export class FakePluginInstall implements PluginInstallPort
{
  entries: FreePluginEntry[] = [];
  readonly calls: string[] = [];
  failure: Error | null = null;
  private pending: (() => void) | null = null;

  pluginInstallCatalog(): ReturnType<PluginInstallPort["pluginInstallCatalog"]>
  {
    return Promise.resolve({ entries: this.entries, files: [], folder: "/data/plugins" });
  }

  installPlugin(id: string, acceptedTerms: boolean): Promise<InstalledPluginRecord>
  {
    this.calls.push(`install:${id}:${String(acceptedTerms)}`);

    return new Promise((resolve, reject) => {
      this.pending = () => {
        if (this.failure !== null) {
          reject(this.failure);

          return;
        }

        this.entries = this.entries.map((entry) => (entry.id === id ? { ...entry, installed: entry.version } : entry));
        resolve({ id, name: id, version: "1", files: [], source: "catalog" });
      };
    });
  }

  finish(): void
  {
    this.pending?.();
    this.pending = null;
  }

  cancelPluginInstall(id: string): Promise<void>
  {
    this.calls.push(`cancel:${id}`);

    return Promise.resolve();
  }

  uninstallPlugin(id: string): Promise<void>
  {
    this.calls.push(`uninstall:${id}`);
    this.entries = this.entries.map((entry) => (entry.id === id ? { ...entry, installed: null } : entry));

    return Promise.resolve();
  }

  installPluginFile(): Promise<InstalledPluginRecord | null>
  {
    this.calls.push("file");

    return Promise.resolve(null);
  }

  listenForPluginInstallProgress(): Promise<() => void>
  {
    return Promise.resolve(() => undefined);
  }
}

import type { PluginInstallPort } from "@/Application/Ports/Interfaces/PluginInstallPort";
import type { PluginInstallProgress } from "@/Application/Ports/Interfaces/PluginInstallProgress";

import type { FreePluginInstallerSnapshot } from "../Interfaces/FreePluginInstallerSnapshot";
import type { FreePluginOutcome } from "../Types/FreePluginOutcome";

export class FreePluginInstaller
{
  static readonly FILE = "file";

  private current: FreePluginInstallerSnapshot = { loaded: false, entries: [], files: [], folder: "", running: {}, errors: {} };
  private readonly listeners = new Set<() => void>();
  private readonly cancelled = new Set<string>();
  private readonly port: PluginInstallPort;
  private readonly rescan: () => Promise<void>;

  constructor(port: PluginInstallPort, rescan: () => Promise<void>)
  {
    this.port = port;
    this.rescan = rescan;
  }

  snapshot(): FreePluginInstallerSnapshot
  {
    return this.current;
  }

  subscribe(listener: () => void): () => void
  {
    this.listeners.add(listener);

    return () => this.listeners.delete(listener);
  }

  async load(): Promise<void>
  {
    const catalog = await this.port.pluginInstallCatalog();

    this.update({ loaded: true, entries: catalog.entries, files: catalog.files, folder: catalog.folder });
  }

  progress(progress: PluginInstallProgress): void
  {
    if (!Object.hasOwn(this.current.running, progress.id)) {
      return;
    }

    this.update({ running: { ...this.current.running, [progress.id]: progress } });
  }

  install(id: string, acceptedTerms: boolean): Promise<FreePluginOutcome>
  {
    return this.run(id, () => this.port.installPlugin(id, acceptedTerms));
  }

  async cancel(id: string): Promise<void>
  {
    this.cancelled.add(id);
    await this.port.cancelPluginInstall(id);
  }

  remove(id: string): Promise<FreePluginOutcome>
  {
    return this.run(id, () => this.port.uninstallPlugin(id));
  }

  installFile(): Promise<FreePluginOutcome>
  {
    return this.run(FreePluginInstaller.FILE, () => this.port.installPluginFile());
  }

  private async run(id: string, work: () => Promise<unknown>): Promise<FreePluginOutcome>
  {
    if (Object.hasOwn(this.current.running, id)) {
      return "busy";
    }

    let outcome: FreePluginOutcome = "done";

    const errors = { ...this.current.errors };

    delete errors[id];
    this.cancelled.delete(id);
    this.update({ running: { ...this.current.running, [id]: null }, errors });

    try {
      await work();
    } catch (error) {
      outcome = this.cancelled.has(id) ? "cancelled" : "failed";

      if (outcome === "failed") {
        this.update({ errors: { ...this.current.errors, [id]: error instanceof Error ? error.message : String(error) } });
      }
    } finally {
      this.cancelled.delete(id);

      const running = { ...this.current.running };

      delete running[id];
      this.update({ running });
    }

    await this.load().catch(() => undefined);
    await this.rescan();

    return outcome;
  }

  private update(change: Partial<FreePluginInstallerSnapshot>): void
  {
    this.current = { ...this.current, ...change };
    this.listeners.forEach((listener) => listener());
  }
}

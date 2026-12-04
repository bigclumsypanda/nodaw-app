import type { FreePluginEntry } from "./FreePluginEntry";
import type { InstalledPluginRecord } from "./InstalledPluginRecord";
import type { PluginInstallProgress } from "./PluginInstallProgress";

export interface PluginInstallPort
{
  pluginInstallCatalog(): Promise<{ readonly entries: readonly FreePluginEntry[]; readonly files: readonly InstalledPluginRecord[]; readonly folder: string }>;
  installPlugin(id: string, acceptedTerms: boolean): Promise<InstalledPluginRecord>;
  cancelPluginInstall(id: string): Promise<void>;
  uninstallPlugin(id: string): Promise<void>;
  installPluginFile(): Promise<InstalledPluginRecord | null>;
  listenForPluginInstallProgress(listener: (progress: PluginInstallProgress) => void): Promise<() => void>;
}

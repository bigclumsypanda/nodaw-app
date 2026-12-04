import type { FreePluginEntry } from "@/Application/Ports/Interfaces/FreePluginEntry";
import type { InstalledPluginRecord } from "@/Application/Ports/Interfaces/InstalledPluginRecord";
import type { PluginInstallProgress } from "@/Application/Ports/Interfaces/PluginInstallProgress";

export interface FreePluginInstallerSnapshot
{
  readonly entries: readonly FreePluginEntry[];
  readonly files: readonly InstalledPluginRecord[];
  readonly loaded: boolean;
  readonly folder: string;
  readonly running: Readonly<Record<string, PluginInstallProgress | null>>;
  readonly errors: Readonly<Record<string, string>>;
}

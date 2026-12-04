import type { FreePluginEntry } from "@/Application/Ports/Interfaces/FreePluginEntry";
import type { PluginInstallProgress } from "@/Application/Ports/Interfaces/PluginInstallProgress";

export interface FreePluginRowProps
{
  readonly entry: FreePluginEntry;
  readonly progress: PluginInstallProgress | null | undefined;
  readonly error: string | undefined;
  readonly onInstall: () => void;
  readonly onCancel: () => void;
  readonly onRemove: () => void;
  readonly onOpenLicence: () => void;
}

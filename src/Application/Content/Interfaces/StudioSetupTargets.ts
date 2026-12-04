import type { ContentProgress } from "@/Application/Ports/Interfaces/ContentProgress";
import type { PluginInstallProgress } from "@/Application/Ports/Interfaces/PluginInstallProgress";

export interface StudioSetupTargets
{
  downloadPack(id: string, acceptedTerms: boolean): Promise<"installed" | "cancelled">;
  cancelPack(id: string): Promise<void>;
  installPlugin(id: string, acceptedTerms: boolean): Promise<"installed" | "cancelled">;
  cancelPlugin(id: string): Promise<void>;
  listenForPackProgress(listener: (progress: ContentProgress) => void): Promise<() => void>;
  listenForPluginProgress(listener: (progress: PluginInstallProgress) => void): Promise<() => void>;
  savePending(pending: { readonly keys: readonly string[]; readonly acceptedTerms: boolean }): Promise<void>;
}

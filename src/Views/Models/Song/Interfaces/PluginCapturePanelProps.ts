import type { PluginEditorTarget } from "@/Application/Plugins/Interfaces/PluginEditorTarget";
import type { PluginLibraryMacro } from "@/Application/Plugins/Interfaces/PluginLibraryMacro";
import type { PluginServices } from "@/Application/Plugins/Interfaces/PluginServices";
import type { ProjectPluginSound } from "@/Domain/Project/Types/ProjectPluginSound";

export interface PluginCapturePanelProps
{
  readonly services: PluginServices;
  readonly target: PluginEditorTarget;
  readonly sound: ProjectPluginSound;
  readonly pluginName: string;
  readonly macros: () => readonly PluginLibraryMacro[];
  readonly onClose: () => void;
}

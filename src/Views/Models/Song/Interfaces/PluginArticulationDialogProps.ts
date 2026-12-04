import type { PluginArticulationEditor } from "@/Application/Plugins/Models/PluginArticulationEditor";
import type { ProjectPluginSound } from "@/Domain/Project/Types/ProjectPluginSound";

export interface PluginArticulationDialogProps
{
  readonly editor: PluginArticulationEditor;
  readonly track: string;
  readonly sound: ProjectPluginSound;
  readonly pluginName: string;
}

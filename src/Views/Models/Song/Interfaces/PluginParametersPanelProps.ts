import type { PluginSlotPlace } from "@/Application/Plugins/Interfaces/PluginSlotPlace";
import type { PluginParameterEditor } from "@/Application/Plugins/Models/PluginParameterEditor";

export interface PluginParametersPanelProps
{
  readonly sound: string;
  readonly editor: PluginParameterEditor;
  readonly revision: string;
  readonly place?: PluginSlotPlace;
}

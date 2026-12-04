import type { PluginSlotPlace } from "@/Application/Plugins/Interfaces/PluginSlotPlace";
import type { PluginParameterEditor } from "@/Application/Plugins/Models/PluginParameterEditor";

export interface MixPluginSlotParametersProps
{
  readonly editor: PluginParameterEditor;
  readonly sound: string;
  readonly place: PluginSlotPlace;
}

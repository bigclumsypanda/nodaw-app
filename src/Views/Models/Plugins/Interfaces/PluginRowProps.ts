import type { PluginManagerRow } from "@/Application/Plugins/Interfaces/PluginManagerRow";
import type { PluginManager } from "@/Application/Plugins/Models/PluginManager";

export interface PluginRowProps
{
  readonly row: PluginManagerRow;
  readonly manager: PluginManager;
}

import type { PluginManagerSnapshot } from "@/Application/Plugins/Interfaces/PluginManagerSnapshot";
import type { PluginManager } from "@/Application/Plugins/Models/PluginManager";

export interface PluginSectionProps
{
  readonly manager: PluginManager;
  readonly snapshot: PluginManagerSnapshot;
}

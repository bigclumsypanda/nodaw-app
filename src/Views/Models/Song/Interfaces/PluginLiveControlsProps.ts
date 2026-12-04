import type { PluginEditorTarget } from "@/Application/Plugins/Interfaces/PluginEditorTarget";
import type { PluginServices } from "@/Application/Plugins/Interfaces/PluginServices";

export interface PluginLiveControlsProps
{
  readonly services: PluginServices;
  readonly target: PluginEditorTarget;
  readonly name: string;
  readonly pluginId?: string;
  readonly busy: boolean;
  readonly run: (work: () => Promise<unknown>) => void;
}

import type { PluginTrackAssigner } from "@/Application/Plugins/Models/PluginTrackAssigner";

export interface PluginPresetPickerProps
{
  readonly track: string;
  readonly presets: PluginTrackAssigner;
  readonly query: string;
}

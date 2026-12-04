import type { PluginIndex } from "@/Application/Plugins/Models/PluginIndex";
import type { PluginTrackAssigner } from "@/Application/Plugins/Models/PluginTrackAssigner";

export interface MixPluginEffectListProps
{
  readonly target: string;
  readonly presets: PluginTrackAssigner;
  readonly index: PluginIndex;
  readonly disabled: boolean;
  readonly onAdded: () => void;
}

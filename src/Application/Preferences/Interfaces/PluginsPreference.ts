import type { PluginQualityOverride } from "@/Application/Plugins/Interfaces/PluginQualityOverride";
import type { PluginSettleSetting } from "@/Application/Ports/Interfaces/PluginSettleSetting";

export interface PluginsPreference
{
  readonly disabled: readonly string[];
  readonly noticeAccepted: boolean;
  readonly settle?: Readonly<Record<string, PluginSettleSetting>>;
  readonly quality?: Readonly<Record<string, PluginQualityOverride>>;
}

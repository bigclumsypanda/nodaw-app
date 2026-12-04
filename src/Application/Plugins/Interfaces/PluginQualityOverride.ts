import type { InstrumentKind } from "../Types/InstrumentKind";
import type { PluginQuality } from "../Types/PluginQuality";

export interface PluginQualityOverride
{
  readonly quality?: PluginQuality;
  readonly disabledKinds?: readonly InstrumentKind[];
}

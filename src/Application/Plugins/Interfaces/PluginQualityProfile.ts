import type { InstrumentKind } from "../Types/InstrumentKind";
import type { PluginQuality } from "../Types/PluginQuality";

export interface PluginQualityProfile
{
  readonly rating: PluginQuality | null;
  readonly kinds: readonly InstrumentKind[];
  readonly kindsFrom: "product" | "name" | null;
  readonly allowed: readonly InstrumentKind[];
  readonly container: boolean;
  readonly presetsAreFinished: boolean;
  readonly product: string | null;
}

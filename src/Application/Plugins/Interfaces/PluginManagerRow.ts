import type { PluginSettleSetting } from "@/Application/Ports/Interfaces/PluginSettleSetting";
import type { PluginFormat } from "@/Domain/Project/Types/PluginFormat";

import type { InstrumentKind } from "../Types/InstrumentKind";
import type { PluginQuality } from "../Types/PluginQuality";

export interface PluginManagerRow
{
  readonly id: string;
  readonly name: string;
  readonly vendor: string;
  readonly version: string;
  readonly format: PluginFormat;
  readonly kind: "instrument" | "effect" | "noteEffect" | "other";
  readonly path: string;
  readonly status: "ok" | "disabled" | "blocked" | "failed";
  readonly reason: string | null;
  readonly presets: number;
  readonly measured: number;
  readonly measureFailed: number;
  readonly measuredSilent: number;
  readonly measuringNow: boolean;
  readonly measuring: boolean;
  readonly bridged: boolean;
  readonly settle: PluginSettleSetting | "auto";
  readonly quality: {
    readonly rating: PluginQuality | null;
    readonly kinds: readonly InstrumentKind[];
    readonly kindsFrom: "product" | "name" | null;
    readonly disabledKinds: readonly InstrumentKind[];
    readonly product: string | null;
    readonly container: boolean;
  };
}

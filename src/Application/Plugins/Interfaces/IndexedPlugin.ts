import type { PluginParamInfo } from "@/Application/Ports/Interfaces/PluginScanReport";
import type { PluginFormat } from "@/Domain/Project/Types/PluginFormat";

export interface IndexedPlugin
{
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly vendor: string;
  readonly version: string;
  readonly format: PluginFormat;
  readonly kind: "instrument" | "effect" | "noteEffect" | "other";
  readonly path: string;
  readonly status: string;
  readonly params: readonly PluginParamInfo[];
  readonly features: readonly string[];
  readonly measuring: boolean;
  readonly bridged: boolean;
}

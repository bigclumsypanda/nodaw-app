import type { PluginFormat } from "@/Domain/Project/Types/PluginFormat";

export interface InstalledPlugin
{
  readonly id: string;
  readonly name: string;
  readonly vendor: string;
  readonly version: string;
  readonly format: PluginFormat;
  readonly file: string;
  readonly kind: "instrument" | "effect" | "noteEffect" | "other";
}

import type { PluginFormat } from "@/Domain/Project/Types/PluginFormat";

export interface PluginParamInfo
{
  readonly id: number;
  readonly name: string;
  readonly module: string;
  readonly min: number;
  readonly max: number;
  readonly default: number;
  readonly stepped: boolean;
  readonly enumerated: boolean;
  readonly hidden: boolean;
  readonly automatable: boolean;
  readonly text: readonly string[];
  readonly value: number;
  readonly valueText: string | null;
  readonly bypass?: boolean;
}

export interface PluginParamPage
{
  readonly section: string;
  readonly name: string;
  readonly params: readonly number[];
}

export interface PluginScanInfo
{
  readonly id: string;
  readonly format: PluginFormat;
  readonly name: string;
  readonly vendor: string;
  readonly version: string;
  readonly features: readonly string[];
  readonly kind: "instrument" | "effect" | "noteEffect" | "other";
  readonly params: readonly PluginParamInfo[];
  readonly audioOutputs?: readonly unknown[];
  readonly error: string | null;
}

export interface PluginPresetInfo
{
  readonly name: string;
  readonly file: string | null;
  readonly key: string | null;
  readonly pluginIds: readonly string[];
  readonly features: readonly string[];
  readonly creators: readonly string[];
  readonly description: string | null;
  readonly fileStamp?: string | null;
}

export interface PluginScanReport
{
  readonly path: string;
  readonly plugins: readonly PluginScanInfo[];
  readonly presets: readonly PluginPresetInfo[];
  readonly error?: string | null;
  readonly bridge?: string | null;
  readonly presetFolders?: readonly string[];
}

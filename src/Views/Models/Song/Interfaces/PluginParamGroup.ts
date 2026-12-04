import type { PluginControl } from "@/Application/Plugins/Interfaces/PluginControl";

export interface PluginParamGroup
{
  readonly title: string;
  readonly params: readonly { readonly param: PluginControl; readonly label: string }[];
}

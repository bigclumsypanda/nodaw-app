import type { PluginSwitchOutput } from "./PluginSwitchOutput";

export interface ArticulationSwitch
{
  readonly keyswitch: number | null;
  readonly cc: { readonly controller: number; readonly value: number } | null;
  readonly plugin?: readonly PluginSwitchOutput[];
}

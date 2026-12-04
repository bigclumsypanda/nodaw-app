import type { PluginControl } from "./PluginControl";

export interface PluginSoundDetails
{
  readonly id: string;
  readonly plugin: string;
  readonly params: readonly PluginControl[];
  readonly total?: number;
  readonly articulations?: readonly { readonly name: string; readonly title: string }[];
  readonly defaultArticulation?: string | null;
}

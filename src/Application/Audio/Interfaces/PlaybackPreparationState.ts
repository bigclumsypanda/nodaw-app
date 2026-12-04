import type { PluginStart } from "./PluginStart";

export interface PlaybackPreparationState
{
  readonly active: number;
  readonly finished: number;
  readonly plugins: readonly PluginStart[];
}

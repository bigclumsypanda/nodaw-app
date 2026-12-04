import type { PluginControl } from "@/Application/Plugins/Interfaces/PluginControl";

export interface PluginSlotReport
{
  readonly target: string;
  readonly sound: string;
  readonly plugin: string;
  readonly applied: readonly string[];
  readonly notApplied: ReadonlyArray<{ readonly param: string; readonly reason: string }>;
  readonly controls: readonly PluginControl[];
}

import type { PluginManagerSnapshot } from "@/Application/Plugins/Interfaces/PluginManagerSnapshot";
import type { PluginInstanceTelemetry } from "@/Application/Ports/Interfaces/PluginInstanceTelemetry";

export interface PluginDiagnosticsSource
{
  readonly snapshot: () => PluginManagerSnapshot;
  readonly instances: () => readonly PluginInstanceTelemetry[];
}

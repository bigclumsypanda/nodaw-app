export interface PluginInstanceTelemetry
{
  readonly instance: number;
  readonly pluginId: string;
  readonly node: string | null;
  readonly misses: number;
  readonly crashed: boolean;
  readonly cpuPercent: number;
  readonly warning: string | null;
  readonly loading: boolean;
}

export interface PluginDiagnosticEntry
{
  readonly id: string;
  readonly name: string;
  readonly vendor: string;
  readonly version: string;
  readonly kind: string;
  readonly file: string;
  readonly status: string;
  readonly reason: string | null;
  readonly instances: readonly { readonly cpuPercent: number; readonly misses: number; readonly crashed: boolean; readonly warning: string | null }[];
}

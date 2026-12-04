export interface PluginTunedSound
{
  readonly track: string;
  readonly sound: string;
  readonly applied: readonly string[];
  readonly notApplied: ReadonlyArray<{ readonly param: string; readonly reason: string }>;
}

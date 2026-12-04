export interface PluginParamTuningResult
{
  readonly params: Readonly<Record<string, number>>;
  readonly texts: Readonly<Record<string, string>>;
  readonly named: ReadonlyArray<{ readonly request: string; readonly id: number }>;
  readonly notApplied: ReadonlyArray<{ readonly param: string; readonly reason: string }>;
}

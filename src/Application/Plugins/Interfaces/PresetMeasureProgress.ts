export interface PresetMeasureProgress
{
  readonly running: boolean;
  readonly plugins: ReadonlyMap<string, { readonly measurable: number; readonly measured: number; readonly failed: number; readonly silent: number; readonly active: boolean }>;
}

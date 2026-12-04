export interface MakeSfxVariant
{
  readonly id: string;
  readonly durationMs: number | null;
  readonly rmsDbfs: number | null;
  readonly peakDbfs: number | null;
  readonly attackMs: number | null;
  readonly centroidHz: number | null;
}

export interface MakeSfxSetResult
{
  readonly prefix: string;
  readonly source: "builtin" | "project" | "library" | "inline" | "generated";
  readonly count: number;
  readonly seed: number;
  readonly variants: readonly MakeSfxVariant[];
  readonly rmsSpreadDb: number | null;
  readonly peakSpreadDb: number | null;
}

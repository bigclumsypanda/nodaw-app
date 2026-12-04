export interface ListenEventWindow
{
  readonly durationMs: number | null;
  readonly rmsDbfs: number | null;
  readonly peakDbfs: number | null;
  readonly attackMs: number | null;
  readonly centroidHz: number | null;
}

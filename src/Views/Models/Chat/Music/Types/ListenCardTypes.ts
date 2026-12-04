export type ListenCardFindingClass = "fault" | "contract" | "observation";

export interface ListenCardFinding
{
  readonly id: string;
  readonly className: ListenCardFindingClass;
  readonly evidence: string;
  readonly confidence: number | null;
  readonly fromFrame: number | null;
  readonly toFrame: number | null;
}

export interface ListenCardRange
{
  readonly fromFrame: number;
  readonly toFrame: number;
  readonly label: string | null;
}

export interface ListenCardEventWindow
{
  readonly durationMs: number | null;
  readonly rmsDbfs: number | null;
  readonly peakDbfs: number | null;
  readonly attackMs: number | null;
  readonly centroidHz: number | null;
}

export interface ListenCardResult
{
  readonly range: ListenCardRange | null;
  readonly findings: readonly ListenCardFinding[];
  readonly eventWindow: ListenCardEventWindow | null;
  readonly warnings: readonly string[];
}

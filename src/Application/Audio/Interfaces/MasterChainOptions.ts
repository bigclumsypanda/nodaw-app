import type { InsertPlan } from "@/Application/Audio/Types/InsertPlan";
import type { PeqBand } from "@/Application/Audio/Types/PeqBand";

export interface MasterChainOptions
{
  readonly target: string | null;
  readonly loudnessDb: number;
  readonly tone: readonly PeqBand[] | null;
  readonly glueShiftDb: number;
  readonly glue: string;
  readonly width: number;
  readonly monoBelowHz: number | null;
  readonly clip: boolean;
  readonly user: readonly InsertPlan[];
}

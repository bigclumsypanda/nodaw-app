import type { PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";

import type { InsertPlan } from "../Types/InsertPlan";
import type { RenderPlanWarning } from "./RenderPlanWarning";

export interface FxChainContext
{
  readonly track: string;
  readonly tempo: number;
  readonly warnings: RenderPlanWarning[];
  readonly plugin: (sound: string, slot: number) => InsertPlan | null;
  readonly performed: Pick<PerformedScore, "markers" | "durationTicks" | "ticksPerQuarter">;
  readonly framesAt: (tick: number) => number;
}

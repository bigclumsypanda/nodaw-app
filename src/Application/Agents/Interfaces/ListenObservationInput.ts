import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import type { PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

export interface ListenObservationInput
{
  readonly plan: RenderPlan;
  readonly score: Score;
  readonly performed: PerformedScore;
  readonly fromFrame: number;
  readonly toFrame: number;
  readonly framesAt: (tick: number) => number;
  readonly harmonyTracks: ReadonlySet<string>;
}

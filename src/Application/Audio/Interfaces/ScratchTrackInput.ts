import type { Score, TrackDef } from "@/Domain/Music/Score/Types/ScoreAst";

import type { RenderPlanWarning } from "./RenderPlanWarning";
import type { TrackPlanSources } from "./TrackPlanSources";

export interface ScratchTrackInput
{
  readonly score: Score;
  readonly track: TrackDef;
  readonly sources: TrackPlanSources;
  readonly warnings: RenderPlanWarning[];
}

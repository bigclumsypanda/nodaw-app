import type { StemAnalysisItem } from "@/Application/Ports/Interfaces/AnalysisPort";
import type { PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

import type { RenderPlan } from "../Types/RenderPlan";
import type { RenderAheadReport } from "./RenderAheadReport";
import type { TakeClipJobs } from "./TakeClipJobs";

export interface PlaybackCompilation
{
  readonly plan: RenderPlan;
  readonly score: Score;
  readonly performed: PerformedScore;
  readonly pending: readonly StemAnalysisItem[];
  readonly takes: TakeClipJobs;
  readonly renderAhead: RenderAheadReport;
  readonly effectInserts: ReadonlyMap<string, ReadonlyMap<number, number>>;
}

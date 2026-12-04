import type { AutoMixReport } from "@/Application/Audio/Interfaces/AutoMixReport";
import type { RenderAheadReport } from "@/Application/Audio/Interfaces/RenderAheadReport";
import type { TakeClipJobs } from "@/Application/Audio/Interfaces/TakeClipJobs";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import type { PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

export type MusicToolCompilation = {
  readonly ok: true;
  readonly score: Score;
  readonly performed: PerformedScore;
  readonly plan: RenderPlan;
  readonly framesAt: (tick: number) => number;
  readonly automix: AutoMixReport;
  readonly takes: TakeClipJobs;
  readonly renderAhead: RenderAheadReport;
} | {
  readonly ok: false;
  readonly error: string;
};

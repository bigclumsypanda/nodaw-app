import type { AutoMixReport } from "@/Application/Audio/Interfaces/AutoMixReport";
import type { RenderAheadReport } from "@/Application/Audio/Interfaces/RenderAheadReport";
import type { RenderPlanWarning } from "@/Application/Audio/Interfaces/RenderPlanWarning";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import type { ScoreDiagnostic } from "@/Domain/Music/Score/Types/ScoreAst";

export interface CompiledReferenceSong
{
  readonly name: string;
  readonly seed: number;
  readonly plan: RenderPlan;
  readonly diagnostics: readonly ScoreDiagnostic[];
  readonly warnings: readonly RenderPlanWarning[];
  readonly automix: AutoMixReport;
  readonly renderAhead: RenderAheadReport;
}

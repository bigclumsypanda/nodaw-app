import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import type { ProjectPluginLock } from "@/Domain/Project/Types/ProjectPluginLock";

import type { AutoMixReport } from "./AutoMixReport";
import type { RenderAheadReport } from "./RenderAheadReport";
import type { RenderPlanWarning } from "./RenderPlanWarning";
import type { TakeClipJobs } from "./TakeClipJobs";

export interface RenderPlanCompilation
{
  readonly plan: RenderPlan;
  readonly warnings: readonly RenderPlanWarning[];
  readonly automix: AutoMixReport;
  readonly plugins: { readonly locks: readonly ProjectPluginLock[]; readonly fingerprints: ReadonlyMap<string, string> };
  readonly takes: TakeClipJobs;
  readonly renderAhead: RenderAheadReport;
  readonly effectInserts: ReadonlyMap<string, ReadonlyMap<number, number>>;
}

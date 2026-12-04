import type { AutoMixReport } from "./AutoMixReport";
import type { RenderAheadReport } from "./RenderAheadReport";
import type { TakeClipJobs } from "./TakeClipJobs";

export interface MixNeeds
{
  readonly automix: AutoMixReport;
  readonly takes: TakeClipJobs;
  readonly renderAhead?: RenderAheadReport;
}

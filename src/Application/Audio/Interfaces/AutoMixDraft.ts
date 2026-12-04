import type { StemMetrics } from "@/Application/Audio/Types/StemMetrics";
import type { TrackPlan } from "@/Application/Audio/Types/TrackPlan";

import type { AutoMixDecision } from "./AutoMixDecision";
import type { AutoMixTrackContext } from "./AutoMixTrackContext";

export interface AutoMixDraft
{
  readonly track: TrackPlan;
  readonly context: AutoMixTrackContext;
  readonly decision: AutoMixDecision;
  readonly metrics: StemMetrics | null;
}

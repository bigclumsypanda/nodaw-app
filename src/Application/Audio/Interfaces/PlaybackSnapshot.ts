import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";

export interface PlaybackSnapshot
{
  readonly revision: number | null;
  readonly plan: RenderPlan;
}

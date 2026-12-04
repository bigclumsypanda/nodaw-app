import type { PlanEvent } from "@/Application/Audio/Types/PlanEvent";

export interface EventWindow
{
  readonly fromFrame: number;
  readonly toFrame: number;
  readonly events: PlanEvent[];
}

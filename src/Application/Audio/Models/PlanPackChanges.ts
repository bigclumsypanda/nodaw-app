import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";

export class PlanPackChanges
{
  static any(previous: RenderPlan, next: RenderPlan): boolean
  {
    return next.dependencies.some((dependency) => previous.dependencies.some((before) => before.id === dependency.id && before.hash !== dependency.hash));
  }
}

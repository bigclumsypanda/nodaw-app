import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";

export interface SfxVariantEntry
{
  readonly text: string;
  readonly plan: RenderPlan;
}

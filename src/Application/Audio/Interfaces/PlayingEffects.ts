import type { RenderPlan } from "../Types/RenderPlan";

export interface PlayingEffects
{
  readonly plan: RenderPlan;
  readonly effectInserts: ReadonlyMap<string, ReadonlyMap<number, number>>;
}

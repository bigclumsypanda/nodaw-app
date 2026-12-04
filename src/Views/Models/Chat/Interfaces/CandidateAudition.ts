import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";

export interface CandidateAudition
{
  readonly playing: string | null;
  readonly error: string | null;
  readonly play: (key: string, plan: RenderPlan, milliseconds: number) => void;
  readonly stop: () => void;
}

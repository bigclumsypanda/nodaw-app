import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import type { SongTagValues } from "@/Domain/Project/Interfaces/SongTagValues";

export interface RenderSongRequest
{
  readonly plan: RenderPlan;
  readonly format?: "ogg" | "wav16";
  readonly credits?: string;
  readonly tags?: SongTagValues;
}

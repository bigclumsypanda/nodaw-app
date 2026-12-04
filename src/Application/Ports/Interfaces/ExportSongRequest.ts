import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import type { SongTagValues } from "@/Domain/Project/Interfaces/SongTagValues";

export interface ExportSongRequest
{
  readonly plan: RenderPlan;
  readonly suggestedName?: string;
  readonly credits?: string;
  readonly tags?: SongTagValues;
}

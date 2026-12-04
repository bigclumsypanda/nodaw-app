import type { RenderPlanWarning } from "@/Application/Audio/Interfaces/RenderPlanWarning";

export interface MissingPackActionsProps
{
  readonly warnings: readonly RenderPlanWarning[];
}

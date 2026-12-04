import type { RenderPlanWarning } from "@/Application/Audio/Interfaces/RenderPlanWarning";

export interface MissingPluginActionsProps
{
  readonly warnings: readonly RenderPlanWarning[];
  readonly onSelectTrack?: (track: string) => void;
}

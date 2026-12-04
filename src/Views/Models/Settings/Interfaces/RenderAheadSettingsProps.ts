import type { PlaybackSession } from "@/Application/Audio/Models/PlaybackSession";
import type { RenderAheadMode } from "@/Application/Audio/Types/RenderAheadMode";
import type { RenderAheadPort } from "@/Application/Ports/Interfaces/RenderAheadPort";

export interface RenderAheadSettingsProps
{
  readonly mode: RenderAheadMode;
  readonly onModeChange: (mode: RenderAheadMode) => void;
  readonly session?: PlaybackSession;
  readonly bridge: RenderAheadPort;
}

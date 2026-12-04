import type { RenderPlanWarning } from "@/Application/Audio/Interfaces/RenderPlanWarning";
import type { AppUsagePort } from "@/Application/Ports/Interfaces/AppUsagePort";
import type { EngineStatus } from "@/Application/Ports/Interfaces/EngineStatus";

import type { PlaybackTelemetryStore } from "../Models/PlaybackTelemetryStore";

export interface SongStatusBarProps
{
  readonly status: EngineStatus | null;
  readonly warnings: readonly RenderPlanWarning[];
  readonly telemetry: PlaybackTelemetryStore;
  readonly trackIds: () => readonly string[];
  readonly memory?: AppUsagePort;
  readonly onSelectTrack?: (track: string) => void;
}

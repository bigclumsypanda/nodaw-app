import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";

import type { PlaybackTelemetryStore } from "../Models/PlaybackTelemetryStore";
import type { SongEffectsFocus } from "../Models/SongEffectsFocus";

export interface EffectsDrawerProps
{
  readonly score: string;
  readonly track: string | null;
  readonly focus: SongEffectsFocus;
  readonly telemetry: PlaybackTelemetryStore;
  readonly trackOrder: readonly string[];
  readonly projectFiles: ProjectFileService;
}

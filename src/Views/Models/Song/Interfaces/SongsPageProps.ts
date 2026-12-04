import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";

import type { PlaybackTelemetryStore } from "../Models/PlaybackTelemetryStore";
import type { SongListActions } from "./SongListActions";

export interface SongsPageProps
{
  readonly project: ProjectFile;
  readonly activeSongId: string;
  readonly telemetry: PlaybackTelemetryStore;
  readonly soundCount: number;
  readonly actions: SongListActions;
  readonly onCreate: () => void;
}

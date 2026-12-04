import type { PlaybackTelemetryStore } from "../Models/PlaybackTelemetryStore";

export interface SongPlayProgressProps
{
  readonly telemetry: PlaybackTelemetryStore;
  readonly durationSeconds: number;
}

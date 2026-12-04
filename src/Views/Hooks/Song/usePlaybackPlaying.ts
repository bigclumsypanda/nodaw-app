import { useCallback, useSyncExternalStore } from "react";

import type { PlaybackTelemetryStore } from "@/Views/Models/Song/Models/PlaybackTelemetryStore";

export function usePlaybackPlaying(telemetry: PlaybackTelemetryStore): boolean
{
  return useSyncExternalStore(useCallback((listener: () => void) => telemetry.subscribe(listener), [telemetry]), () => telemetry.playing());
}

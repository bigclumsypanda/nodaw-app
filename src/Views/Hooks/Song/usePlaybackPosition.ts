import { useCallback, useSyncExternalStore } from "react";

import type { PlaybackTelemetryStore } from "@/Views/Models/Song/Models/PlaybackTelemetryStore";

export function usePlaybackPosition(telemetry: PlaybackTelemetryStore): number
{
  return useSyncExternalStore(useCallback((listener: () => void) => telemetry.subscribe(listener), [telemetry]), () => telemetry.position());
}

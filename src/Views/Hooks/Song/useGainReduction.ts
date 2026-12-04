import { useCallback, useSyncExternalStore } from "react";

import type { PlaybackTelemetryStore } from "@/Views/Models/Song/Models/PlaybackTelemetryStore";

export function useGainReduction(telemetry: PlaybackTelemetryStore, track: number | null): number
{
  return useSyncExternalStore(useCallback((listener: () => void) => telemetry.subscribe(listener), [telemetry]), () => (track === null ? 0 : Math.round(telemetry.gainReduction(track) * 10) / 10));
}

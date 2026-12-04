import { useCallback, useSyncExternalStore } from "react";

import { MeterScale } from "@/Views/Models/Song/Models/MeterScale";
import type { PlaybackTelemetryStore } from "@/Views/Models/Song/Models/PlaybackTelemetryStore";
import type { PlaybackMeterSlot } from "@/Views/Models/Song/Types/PlaybackMeterSlot";

export function usePlaybackMeter(telemetry: PlaybackTelemetryStore, slot: PlaybackMeterSlot): number
{
  return useSyncExternalStore(useCallback((listener: () => void) => telemetry.subscribe(listener), [telemetry]), () => Math.round(MeterScale.fraction(telemetry.meter(slot)) * 100));
}

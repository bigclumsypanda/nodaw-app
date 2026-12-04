import { useCallback, useSyncExternalStore } from "react";

import type { EngineLoadView } from "@/Views/Models/Song/Interfaces/EngineLoadView";
import type { PlaybackTelemetryStore } from "@/Views/Models/Song/Models/PlaybackTelemetryStore";

export function useEngineLoad(telemetry: PlaybackTelemetryStore): EngineLoadView
{
  return useSyncExternalStore(useCallback((listener: () => void) => telemetry.subscribeLoad(listener), [telemetry]), () => telemetry.loadView());
}

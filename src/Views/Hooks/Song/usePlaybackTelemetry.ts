import { useEffect, useState } from "react";

import type { PlaybackSession } from "@/Application/Audio/Models/PlaybackSession";
import { PlaybackTelemetryStore } from "@/Views/Models/Song/Models/PlaybackTelemetryStore";

export function usePlaybackTelemetry(session: PlaybackSession): PlaybackTelemetryStore
{
  const [telemetry] = useState(() => new PlaybackTelemetryStore());

  useEffect(() => {
    let unsubscribe: (() => void) | null = null;
    let active = true;

    telemetry.spectrum.connect((target) => void session.spectrum.set(target).catch(() => undefined));

    void session.subscribeTelemetry((next) => telemetry.update(next)).then((off) => {
      if (active) {
        unsubscribe = off;
      } else {
        off();
      }
    }).catch(() => undefined);

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [session, telemetry]);

  return telemetry;
}

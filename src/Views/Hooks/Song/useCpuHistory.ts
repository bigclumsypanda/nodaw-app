import { useEffect, useRef, useState } from "react";

import { CPU_HISTORY_LENGTH, CPU_POLL_MS } from "@/Views/Models/Song/Config/EngineLoadConfig";
import type { AppCpuView } from "@/Views/Models/Song/Interfaces/AppCpuView";
import { CpuMeterReading } from "@/Views/Models/Song/Models/CpuMeterReading";
import type { PlaybackTelemetryStore } from "@/Views/Models/Song/Models/PlaybackTelemetryStore";

export function useCpuHistory(telemetry: PlaybackTelemetryStore, app: AppCpuView): readonly number[]
{
  const [history, setHistory] = useState<readonly number[]>([]);
  const latest = useRef(app);

  useEffect(() => {
    latest.current = app;
  }, [app]);

  useEffect(() => {
    const timer = setInterval(() => {
      const reading = CpuMeterReading.of(telemetry.loadView().load, latest.current);

      if (reading !== null) {
        setHistory((previous) => [...previous, reading.value].slice(-CPU_HISTORY_LENGTH));
      }
    }, CPU_POLL_MS);

    return () => clearInterval(timer);
  }, [telemetry]);

  return history;
}

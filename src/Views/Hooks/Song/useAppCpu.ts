import { useEffect, useState } from "react";

import type { AppUsagePort } from "@/Application/Ports/Interfaces/AppUsagePort";
import { CPU_PEAK_WINDOW_MS, CPU_POLL_MS } from "@/Views/Models/Song/Config/EngineLoadConfig";
import type { AppCpuView } from "@/Views/Models/Song/Interfaces/AppCpuView";

const NONE: AppCpuView = { now: null, peak: null };

export function useAppCpu(usage: AppUsagePort | undefined): AppCpuView
{
  const [view, setView] = useState<AppCpuView>(NONE);

  useEffect(() => {
    if (usage === undefined) {
      return;
    }

    let live = true;
    const recent: { readonly at: number; readonly value: number }[] = [];

    const read = (): void => {
      void usage.getCpuUsage().then((value) => {
        if (!live || value === null) {
          return;
        }

        const now = Date.now();

        recent.push({ at: now, value });

        while ((recent[0]?.at ?? now) < now - CPU_PEAK_WINDOW_MS) {
          recent.shift();
        }

        setView({ now: value, peak: Math.max(...recent.map((reading) => reading.value)) });
      }).catch(() => undefined);
    };

    read();

    const timer = setInterval(read, CPU_POLL_MS);

    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [usage]);

  return view;
}

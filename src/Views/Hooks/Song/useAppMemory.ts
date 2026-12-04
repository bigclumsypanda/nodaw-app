import { useEffect, useState } from "react";

import type { AppUsagePort } from "@/Application/Ports/Interfaces/AppUsagePort";
import { MEMORY_HISTORY_LENGTH, MEMORY_POLL_MS } from "@/Views/Models/Song/Config/EngineLoadConfig";
import type { AppMemoryView } from "@/Views/Models/Song/Interfaces/AppMemoryView";

const NONE: AppMemoryView = { bytes: null, history: [], system: null };

export function useAppMemory(memory: Pick<AppUsagePort, "getMemoryUsage" | "getSystemMemory">): AppMemoryView
{
  const [view, setView] = useState<AppMemoryView>(NONE);

  useEffect(() => {
    let live = true;

    const read = (): void => {
      void Promise.all([memory.getMemoryUsage(), memory.getSystemMemory().catch(() => null)]).then(([bytes, system]) => {
        if (live && bytes !== null) {
          setView((previous) => ({ bytes, system, history: [...previous.history, bytes].slice(-MEMORY_HISTORY_LENGTH) }));
        }
      }).catch(() => undefined);
    };

    read();

    const timer = setInterval(read, MEMORY_POLL_MS);

    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [memory]);

  return view;
}

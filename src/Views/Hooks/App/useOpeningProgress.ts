import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import type { PlaybackPreparation } from "@/Application/Audio/Models/PlaybackPreparation";

import type { OpeningPluginSource } from "@/Views/Models/App/Interfaces/OpeningPluginSource";
import type { OpeningProgress } from "@/Views/Models/App/Interfaces/OpeningProgress";

const TICK_MS = 500;

const STAGE_ORDER = { restoring: 0, launching: 1, waiting: 2 } as const;

export function useOpeningProgress(preparation: PlaybackPreparation, source: OpeningPluginSource, visible: boolean): OpeningProgress
{
  const loads = useSyncExternalStore(useCallback((listener: () => void) => preparation.subscribe(listener), [preparation]), () => preparation.state());
  const [now, setNow] = useState(() => performance.now());
  const shownAt = useRef(0);
  const latest = useRef(source);

  useEffect(() => {
    latest.current = source;
  });

  useEffect(() => {
    let stop: (() => void) | null = null;
    let live = true;

    void latest.current.listen((event) => {
      if (event.kind === "starting") {
        preparation.started(event.node, event.name, event.stage);
      }
    }).then((unlisten) => {
      if (live) {
        stop = unlisten;
      } else {
        unlisten();
      }
    }).catch(() => undefined);

    return () => {
      live = false;
      stop?.();
    };
  }, [preparation]);

  useEffect(() => {
    if (!visible) {
      return;
    }

    shownAt.current = performance.now();
    setNow(shownAt.current);

    const timer = setInterval(() => setNow(performance.now()), TICK_MS);

    return () => clearInterval(timer);
  }, [visible]);

  const starting = loads.plugins
    .filter((plugin) => plugin.stage !== "ready")
    .map((plugin) => ({
      name: plugin.name ?? source.nameOf(plugin.plugin),
      stage: plugin.stage === "ready" ? "waiting" as const : plugin.stage,
      seconds: Math.max(0, Math.floor((now - plugin.since) / 1000)),
    }))
    .sort((left, right) => STAGE_ORDER[left.stage] - STAGE_ORDER[right.stage] || right.seconds - left.seconds);

  return {
    total: loads.plugins.length,
    ready: loads.plugins.length - starting.length,
    starting,
    seconds: Math.max(0, Math.floor((now - shownAt.current) / 1000)),
  };
}

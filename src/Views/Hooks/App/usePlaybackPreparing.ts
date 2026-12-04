import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import type { PlaybackPreparation } from "@/Application/Audio/Models/PlaybackPreparation";

const SHOWN_AFTER_MS = 400;
const SHOWN_AT_LEAST_MS = 500;

export function usePlaybackPreparing(preparation: PlaybackPreparation): boolean
{
  const active = useSyncExternalStore(useCallback((listener: () => void) => preparation.subscribe(listener), [preparation]), () => preparation.state().active > 0);
  const [shown, setShown] = useState(false);
  const shownAt = useRef(0);

  useEffect(() => {
    if (active) {
      const timer = setTimeout(() => {
        shownAt.current = performance.now();
        setShown(true);
      }, SHOWN_AFTER_MS);

      return () => clearTimeout(timer);
    }

    const timer = setTimeout(() => setShown(false), Math.max(0, shownAt.current + SHOWN_AT_LEAST_MS - performance.now()));

    return () => clearTimeout(timer);
  }, [active]);

  return shown;
}

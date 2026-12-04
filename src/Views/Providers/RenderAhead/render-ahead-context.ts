import { createContext, useCallback, useContext, useSyncExternalStore } from "react";

import type { RenderAheadSnapshot } from "@/Application/Audio/Interfaces/RenderAheadSnapshot";
import type { PlaybackRenderAhead } from "@/Application/Audio/Models/PlaybackRenderAhead";

export const RenderAheadContext = createContext<PlaybackRenderAhead | null>(null);

const IDLE: RenderAheadSnapshot = { mode: "off", tracks: new Map(), done: 0, total: 0, opening: null };

export function useRenderAhead(): PlaybackRenderAhead | null
{
  return useContext(RenderAheadContext);
}

export function useRenderAheadSnapshot(): RenderAheadSnapshot
{
  const renderAhead = useRenderAhead();
  const subscribe = useCallback((listener: () => void) => renderAhead?.store.subscribe(listener) ?? (() => undefined), [renderAhead]);

  return useSyncExternalStore(subscribe, () => renderAhead?.store.snapshot() ?? IDLE);
}

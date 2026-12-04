import { useEffect } from "react";

import type { PlaybackRenderAhead } from "@/Application/Audio/Models/PlaybackRenderAhead";

export function useClipTrackLive(renderAhead: PlaybackRenderAhead, track: string | null): void
{
  useEffect(() => {
    void renderAhead.keepLiveForClip(track).catch(() => undefined);
  }, [renderAhead, track]);
}

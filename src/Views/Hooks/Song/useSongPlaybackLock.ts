import { useEffect, useMemo, useRef, useState } from "react";

import type { SongPlaybackLock } from "./Interfaces/SongPlaybackLock";
import type { SongPlaybackLockInput } from "./Interfaces/SongPlaybackLockInput";

export function useSongPlaybackLock({ lock, playing, listening, previewVariant }: SongPlaybackLockInput): SongPlaybackLock
{
  const [variantAudition, setVariantAudition] = useState(false);
  const wasPlaying = useRef(playing);
  const songPlaying = playing && !listening && !(variantAudition && previewVariant !== null);

  useEffect(() => {
    if (wasPlaying.current && !playing) {
      setVariantAudition(false);
    }

    wasPlaying.current = playing;
  }, [playing]);

  useEffect(() => {
    if (!songPlaying) {
      return;
    }

    return lock.acquire("playback");
  }, [lock, songPlaying]);

  return useMemo(() => ({ variantAuditioned: () => setVariantAudition(true), variantKept: () => setVariantAudition(false) }), []);
}

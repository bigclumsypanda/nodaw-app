import { useCallback, useEffect, useRef, useState } from "react";

import type { PlaybackSession } from "@/Application/Audio/Models/PlaybackSession";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import type { CandidateAudition } from "@/Views/Models/Chat/Interfaces/CandidateAudition";

export function useCandidateAudition(session: Pick<PlaybackSession, "previewPlan" | "endPreview"> | null): CandidateAudition | null
{
  const [playing, setPlaying] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<number | null>(null);
  const sounding = useRef(false);
  const request = useRef(0);

  const clearTimer = (): void => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  };

  const stop = useCallback((): void => {
    request.current += 1;
    clearTimer();
    setPlaying(null);

    if (sounding.current) {
      sounding.current = false;
      void session?.endPreview();
    }
  }, [session]);

  const play = useCallback((key: string, plan: RenderPlan, milliseconds: number): void => {
    clearTimer();
    setError(null);

    if (session === null) {
      return;
    }

    request.current += 1;

    const current = request.current;

    setPlaying(key);
    sounding.current = true;

    session.previewPlan(plan).then(() => {
      if (request.current === current) {
        timer.current = window.setTimeout(stop, milliseconds);
      }
    }, (reason: unknown) => {
      if (request.current !== current) {
        return;
      }

      stop();
      setError(reason instanceof Error ? reason.message : String(reason));
    });
  }, [session, stop]);

  useEffect(() => stop, [stop]);

  return session === null ? null : { playing, error, play, stop };
}

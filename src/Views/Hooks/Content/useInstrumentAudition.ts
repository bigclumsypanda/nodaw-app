import { useCallback, useEffect, useRef, useState } from "react";

import { InstrumentAuditionPlans } from "@/Application/Content/Models/InstrumentAuditionPlans";
import type { ContentPackInstrument } from "@/Application/Ports/Interfaces/ContentPort";
import type { InstrumentAudition } from "@/Views/Models/Content/Interfaces/InstrumentAudition";
import type { InstrumentAuditionInput } from "@/Views/Models/Content/Interfaces/InstrumentAuditionInput";

export function useInstrumentAudition({ session, content }: InstrumentAuditionInput): InstrumentAudition | null
{
  const [playing, setPlaying] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<number | null>(null);
  const sounding = useRef(false);

  const clearTimer = (): void => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  };

  const stop = useCallback((): void => {
    clearTimer();
    setPlaying(null);

    if (sounding.current) {
      sounding.current = false;
      void session?.endPreview();
    }
  }, [session]);

  const play = useCallback((instrument: ContentPackInstrument): void => {
    clearTimer();
    setError(null);

    if (session === null) {
      return;
    }

    try {
      const plan = InstrumentAuditionPlans.of(instrument, content());

      setPlaying(instrument.id);
      sounding.current = true;
      timer.current = window.setTimeout(stop, InstrumentAuditionPlans.milliseconds(plan));

      void session.previewPlan(plan).catch((reason: unknown) => {
        stop();
        setError(reason instanceof Error ? reason.message : String(reason));
      });
    } catch (reason) {
      stop();
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }, [content, session, stop]);

  useEffect(() => stop, [stop]);

  return session === null ? null : { playing, error, play, stop };
}

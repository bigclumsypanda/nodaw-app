import { useEffect, useMemo, useRef, useState } from "react";

import { SoundSwapModel } from "@/Application/Audio/Models/SoundSwapModel";
import { ScoreTransactionEngine } from "@/Domain/Transactions/Models/ScoreTransactionEngine";
import { useStableHandlers } from "@/Views/Hooks/App/useStableHandlers";
import type { SoundAudition } from "@/Views/Models/Song/Interfaces/SoundAudition";
import { SongLoopValue } from "@/Views/Models/Song/Models/SongLoopValue";
import { SoundAuditionPart } from "@/Views/Models/Song/Models/SoundAuditionPart";
import type { SoundTried } from "@/Views/Models/Song/Types/SoundTried";

import type { AuditionTransportState } from "./Interfaces/AuditionTransportState";
import type { SoundAuditionInput } from "./Interfaces/SoundAuditionInput";

export function useSoundAudition(input: SoundAuditionInput): SoundAudition
{
  const { session, score, parsed, performed, parts, selectedPart, playing, engineLoop, soloOf, onSolo, onLoopValue, onCommit } = input;
  const [before, setBefore] = useState<AuditionTransportState | null>(null);
  const [tried, setTried] = useState<SoundTried | null>(null);
  const current = useRef<SoundTried | null>(null);
  const heard = useRef(false);

  const request = (track: string, sound: string | null): void => {
    if (sound === null) {
      current.current = null;
      setTried(null);
      void session.preview(null);

      return;
    }

    const outcome = ScoreTransactionEngine.applyBatch(score, SoundSwapModel.commands(parsed, track, sound));

    if (!outcome.ok) {
      return;
    }

    const next: SoundTried = { track, sound, loading: true };

    current.current = next;
    setTried(next);

    void session.preview(outcome.text).then(() => {
      if (current.current === next) {
        current.current = { ...next, loading: false };
        setTried(current.current);
      }
    });
  };

  const restore = async (state: AuditionTransportState, dropTried: boolean): Promise<void> => {
    setBefore(null);
    heard.current = false;

    if (!state.playing) {
      await session.pause();
    }

    if (dropTried) {
      request(state.track, null);
    }

    await onSolo(state.track, state.solo);

    if (state.loop === null) {
      onLoopValue("off");
      await session.clearLoop();

      return;
    }

    await session.loopFrames(state.loop.start, state.loop.end);
  };

  const listen = (track: string): void => {
    if (before !== null) {
      return;
    }

    const part = SoundAuditionPart.of({ track, parts, performed, selectedPart });

    setBefore({ track, playing, loop: engineLoop, solo: soloOf(track) });
    heard.current = false;

    const start = async (): Promise<void> => {
      await onSolo(track, true);

      if (part !== null) {
        onLoopValue(SongLoopValue.of(part));
        await session.loopSection(part.section, part.occurrence, part.variant);
      }

      await session.play();
    };

    void start();
  };

  const finish = (): void => {
    const tried = current.current;

    if (before !== null) {
      void restore(before, tried !== null);

      return;
    }

    if (tried !== null) {
      request(tried.track, null);
    }
  };

  const toggleTry = (track: string, sound: string): void => {
    if (current.current?.track === track && current.current.sound === sound) {
      request(track, null);

      return;
    }

    listen(track);
    request(track, sound);
  };

  const keep = (track: string, sound: string): void => {
    current.current = null;
    setTried(null);
    onCommit(SoundSwapModel.commands(parsed, track, sound));

    if (before !== null) {
      void restore(before, false);
    }
  };

  const toggleListen = (track: string): void => {
    if (before !== null) {
      finish();

      return;
    }

    listen(track);
  };

  const handlers = useStableHandlers({ toggleTry, keep, toggleListen, finish });
  const listening = before !== null;

  useEffect(() => {
    if (!listening) {
      return;
    }

    if (playing) {
      heard.current = true;

      return;
    }

    if (heard.current) {
      handlers.finish();
    }
  }, [handlers, listening, playing]);

  return useMemo(() => ({ playing, listening, tried, ...handlers }), [handlers, listening, playing, tried]);
}

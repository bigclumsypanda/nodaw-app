import { useEffect, useRef } from "react";

import { SoundSwapModel } from "@/Application/Audio/Models/SoundSwapModel";
import type { SoundSwapTileState } from "@/Views/Models/Song/Types/SoundSwapTileState";

import type { SoundTrial } from "./Interfaces/SoundTrial";
import type { SoundTrialInput } from "./Interfaces/SoundTrialInput";

export function useSoundTrial({ audition, score, track, apply }: SoundTrialInput): SoundTrial
{
  const latest = useRef(audition);
  const started = useRef(false);

  latest.current = audition;

  useEffect(() => {
    return () => {
      if (started.current) {
        started.current = false;
        latest.current?.finish();
      }
    };
  }, [track]);

  const stateOf = (sound: string): SoundSwapTileState => {
    const tried = audition?.tried;

    if (tried?.track !== track || tried.sound !== sound) {
      return "idle";
    }

    return tried.loading ? "loading" : "playing";
  };

  const toggle = (sound: string): void => {
    started.current = true;
    audition?.toggleTry(track, sound);
  };

  const choose = (sound: string): void => {
    const session = audition !== undefined && (audition.listening || audition.tried !== null);

    if (!session) {
      apply(SoundSwapModel.commands(score, track, sound));

      return;
    }

    started.current = false;
    audition.keep(track, sound);
  };

  const toggleListen = (): void => {
    started.current = true;
    audition?.toggleListen(track);
  };

  return { available: audition !== undefined, listening: audition?.listening ?? false, toggleListen, stateOf, toggle, choose };
}

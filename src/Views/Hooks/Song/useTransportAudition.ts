import type { PlaybackAuditionState } from "@/Application/Audio/Interfaces/PlaybackAuditionState";
import type { PlaybackSession } from "@/Application/Audio/Models/PlaybackSession";

import { useAuditionState } from "./useAuditionState";

export function useTransportAudition(session: PlaybackSession, onPinned: () => void): {
  readonly state: PlaybackAuditionState;
  readonly playSide: (side: "a" | "b") => void;
  readonly togglePin: () => void;
}
{
  const state = useAuditionState(session.audition);

  const togglePin = (): void => {
    if (state.pinned) {
      void session.unpinBaseline();

      return;
    }

    session.pinBaseline();
    onPinned();
  };

  return {
    state,
    playSide: (side) => void (side === "a" ? session.auditionBefore() : session.auditionAfter()),
    togglePin,
  };
}

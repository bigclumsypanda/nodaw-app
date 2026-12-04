import { useSyncExternalStore } from "react";

import type { PlaybackAuditionState } from "@/Application/Audio/Interfaces/PlaybackAuditionState";
import type { PlaybackAudition } from "@/Application/Audio/Models/PlaybackAudition";

export function useAuditionState(audition: Pick<PlaybackAudition, "state" | "subscribe">): PlaybackAuditionState
{
  return useSyncExternalStore((listener) => audition.subscribe(listener), () => audition.state());
}

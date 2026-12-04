import type { PlaybackAuditionState } from "@/Application/Audio/Interfaces/PlaybackAuditionState";

export interface TransportAuditionProps
{
  readonly state: PlaybackAuditionState;
  readonly canPin: boolean;
  readonly onTogglePin: () => void;
  readonly onPlaySide: (side: "a" | "b") => void;
}

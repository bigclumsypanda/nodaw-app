import type { SoundSwapTileState } from "@/Views/Models/Song/Types/SoundSwapTileState";

export interface SoundTrial
{
  readonly available: boolean;
  readonly listening: boolean;
  readonly toggleListen: () => void;
  readonly stateOf: (sound: string) => SoundSwapTileState;
  readonly toggle: (sound: string) => void;
  readonly choose: (sound: string) => void;
}

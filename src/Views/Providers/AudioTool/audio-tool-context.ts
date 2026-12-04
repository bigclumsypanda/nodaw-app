import { createContext, useContext } from "react";

import type { AudioEditTool } from "@/Views/Models/Song/Types/AudioEditTool";
import type { AudioSnap } from "@/Views/Models/Song/Types/AudioSnap";

import type { AudioToolState } from "./Interfaces/AudioToolState";

export const AudioToolContext = createContext<AudioToolState>({ tool: "move", snap: "bar", track: null });

export function useAudioTool(track: string): { readonly tool: AudioEditTool; readonly snap: AudioSnap }
{
  const state = useContext(AudioToolContext);

  return state.track === track ? state : { tool: "move", snap: state.snap };
}

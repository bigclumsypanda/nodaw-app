import { createContext, useContext } from "react";

import type { TakeClipsContextValue } from "./Interfaces/TakeClipsContextValue";

export const TakeClipsContext = createContext<TakeClipsContextValue | null>(null);

export function useTakeClips(): TakeClipsContextValue | null
{
  return useContext(TakeClipsContext);
}

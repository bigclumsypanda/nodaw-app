import { createContext, useContext } from "react";

import type { TipsContextValue } from "./Interfaces/TipsContextValue";

export const TipsContext = createContext<TipsContextValue | null>(null);

export function useTips(): TipsContextValue | null
{
  return useContext(TipsContext);
}

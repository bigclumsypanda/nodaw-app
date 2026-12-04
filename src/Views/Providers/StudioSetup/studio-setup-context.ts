import { createContext, useContext } from "react";

import type { StudioSetupContextValue } from "./Interfaces/StudioSetupContextValue";

export const StudioSetupContext = createContext<StudioSetupContextValue | null>(null);

export function useStudioSetup(): StudioSetupContextValue | null
{
  return useContext(StudioSetupContext);
}

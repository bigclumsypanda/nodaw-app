import { createContext, useContext } from "react";

import type { PluginsContextValue } from "./Interfaces/PluginsContextValue";

export const PluginsContext = createContext<PluginsContextValue | null>(null);

export function usePlugins(): PluginsContextValue | null
{
  return useContext(PluginsContext);
}

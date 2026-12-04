import { createContext, useContext } from "react";

import type { SongsExportContextValue } from "./Interfaces/SongsExportContextValue";

export const SongsExportContext = createContext<SongsExportContextValue | null>(null);

export function useSongsExport(): SongsExportContextValue | null
{
  return useContext(SongsExportContext);
}

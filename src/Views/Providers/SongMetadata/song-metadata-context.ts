import { createContext, useContext } from "react";

import type { SongMetadataContextValue } from "./Interfaces/SongMetadataContextValue";

export const SongMetadataContext = createContext<SongMetadataContextValue | null>(null);

export function useSongMetadata(): SongMetadataContextValue | null
{
  return useContext(SongMetadataContext);
}

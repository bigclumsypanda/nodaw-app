import { createContext, useContext } from "react";

import type { ContentLibrary } from "./Interfaces/ContentLibrary";

export const ContentContext = createContext<ContentLibrary | null>(null);

export function useContent(): ContentLibrary
{
  const value = useContext(ContentContext);

  if (value === null) {
    throw new Error("useContent must be used inside ContentProvider");
  }

  return value;
}

import { createContext, useContext } from "react";

import type { AssistantFilesContextValue } from "./Interfaces/AssistantFilesContextValue";

export const AssistantFilesContext = createContext<AssistantFilesContextValue | null>(null);

export function useAssistantFiles(): AssistantFilesContextValue | null
{
  return useContext(AssistantFilesContext);
}

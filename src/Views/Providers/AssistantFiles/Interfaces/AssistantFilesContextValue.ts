import type { AssistantFileServices } from "@/Application/AssistantFiles/Interfaces/AssistantFileServices";

export interface AssistantFilesContextValue
{
  readonly services: AssistantFileServices;
  readonly projectId: string | null;
}

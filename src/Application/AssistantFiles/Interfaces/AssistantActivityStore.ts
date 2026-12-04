import type { AssistantActivityEntry } from "./AssistantActivityEntry";

export interface AssistantActivityStore
{
  append(projectId: string, entry: AssistantActivityEntry): Promise<void>;
  list(projectId: string, limit: number): Promise<readonly AssistantActivityEntry[]>;
}

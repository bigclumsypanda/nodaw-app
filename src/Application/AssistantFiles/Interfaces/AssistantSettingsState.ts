import type { AssistantLocations } from "@/Application/Ports/Interfaces/AssistantStudioPort";

import type { AssistantActivityEntry } from "./AssistantActivityEntry";

export interface AssistantSettingsState
{
  readonly loaded: boolean;
  readonly enabled: boolean;
  readonly locations: AssistantLocations | null;
  readonly activity: readonly AssistantActivityEntry[];
  readonly error: string | null;
}

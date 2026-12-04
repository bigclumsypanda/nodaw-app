import type { NoDawAgentEvent } from "@/Application/Agents/Types/NoDawAgentEvent";
import type { ProjectEditLock } from "@/Application/Projects/ProjectFiles/Models/ProjectEditLock";

import type { McpServerCallContext } from "./McpServerCallContext";
import type { McpServerToolSet } from "./McpServerToolSet";

export interface McpServerToolServiceDependencies
{
  readonly resolveToolSet: () => Promise<McpServerToolSet>;
  readonly onEvent: (event: NoDawAgentEvent, call: McpServerCallContext) => void;
  readonly createCallId?: () => string;
  readonly isToolEnabled?: (name: string) => boolean;
  readonly editLock?: Pick<ProjectEditLock, "acquire">;
}

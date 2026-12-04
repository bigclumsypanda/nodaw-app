import type { ProjectAgentTurnRequest } from "@/Application/Agents/Interfaces/ProjectAgentTurnRequest";
import type { TurnContextFocus } from "@/Application/Agents/Interfaces/TurnContextFocus";

export interface ProjectChatTurnRequest extends ProjectAgentTurnRequest
{
  readonly focus?: TurnContextFocus | null;
}

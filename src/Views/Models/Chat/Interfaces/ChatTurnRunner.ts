import type { ProjectAgentRuntimeKind } from "@/Application/Agents/Types/ProjectAgentRuntimeKind";
import type { ProjectChatTurnOutcome } from "../Types/ProjectChatTurnOutcome";
import type { ProjectChatTurnRequest } from "../Types/ProjectChatTurnRequest";

export interface ChatTurnRunner
{
  readonly kind?: ProjectAgentRuntimeKind;
  readonly switchContext: (chatId: string | null) => void;
  readonly runTurn: (request: ProjectChatTurnRequest) => Promise<ProjectChatTurnOutcome>;
}

import type { ProjectAgentRuntimeKind } from "../Types/ProjectAgentRuntimeKind";
import type { ProjectAgentTurnOutcome } from "./ProjectAgentTurnOutcome";
import type { ProjectAgentTurnRequest } from "./ProjectAgentTurnRequest";

export interface ProjectAgentRunner
{
  readonly kind: ProjectAgentRuntimeKind;
  contextKeyFor(chatId: string): string | null;
  switchContext(chatId: string | null): void;
  runTurn(request: ProjectAgentTurnRequest): Promise<ProjectAgentTurnOutcome>;
  abort(): void;
}

import type { ProjectAgentRunner } from "@/Application/Agents/Interfaces/ProjectAgentRunner";
import type { ProjectAgentTurnOutcome } from "@/Application/Agents/Interfaces/ProjectAgentTurnOutcome";
import type { ProjectAgentTurnRequest } from "@/Application/Agents/Interfaces/ProjectAgentTurnRequest";
import type { ProjectAgentRuntimeKind } from "@/Application/Agents/Types/ProjectAgentRuntimeKind";
import type { ProjectEditLock } from "@/Application/Projects/ProjectFiles/Models/ProjectEditLock";

export class EditLockingAgentRunner implements ProjectAgentRunner
{
  private readonly inner: ProjectAgentRunner;
  private readonly lock: Pick<ProjectEditLock, "acquire">;

  constructor(inner: ProjectAgentRunner, lock: Pick<ProjectEditLock, "acquire">)
  {
    this.inner = inner;
    this.lock = lock;
  }

  get kind(): ProjectAgentRuntimeKind
  {
    return this.inner.kind;
  }

  contextKeyFor(chatId: string): string | null
  {
    return this.inner.contextKeyFor(chatId);
  }

  switchContext(chatId: string | null): void
  {
    this.inner.switchContext(chatId);
  }

  abort(): void
  {
    this.inner.abort();
  }

  async runTurn(request: ProjectAgentTurnRequest): Promise<ProjectAgentTurnOutcome>
  {
    const release = this.lock.acquire("agent");

    try {
      return await this.inner.runTurn(request);
    } finally {
      release();
    }
  }
}

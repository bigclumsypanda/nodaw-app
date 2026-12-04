import type { ProjectAgentRunner } from "@/Application/Agents/Interfaces/ProjectAgentRunner";
import type { ProjectAgentTurnOutcome } from "@/Application/Agents/Interfaces/ProjectAgentTurnOutcome";
import type { ProjectAgentTurnRequest } from "@/Application/Agents/Interfaces/ProjectAgentTurnRequest";
import type { ProjectAgentRuntimeKind } from "@/Application/Agents/Types/ProjectAgentRuntimeKind";

import type { AgentCompletion, AgentCompletionAnnouncer } from "./Interfaces/AgentCompletionAnnouncer";
import type { AgentCompletionNotifyingRunnerDependencies } from "./Interfaces/AgentCompletionNotifyingRunnerDependencies";

export class AgentCompletionNotifyingRunner implements ProjectAgentRunner
{
  private readonly inner: ProjectAgentRunner;
  private readonly announcer: AgentCompletionAnnouncer;

  constructor({ inner, announcer }: AgentCompletionNotifyingRunnerDependencies)
  {
    this.inner = inner;
    this.announcer = announcer;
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
    let outcome: ProjectAgentTurnOutcome;

    try {
      outcome = await this.inner.runTurn(request);
    } catch (error) {
      await this.announce({ kind: "error" });

      throw error;
    }

    const completion = AgentCompletionNotifyingRunner.toCompletion(outcome);

    if (completion !== null) {
      await this.announce(completion);
    }

    return outcome;
  }

  private static toCompletion(outcome: ProjectAgentTurnOutcome): AgentCompletion | null
  {
    switch (outcome.result.outcome) {
      case "completed":
      case "step-limit":
        return { kind: "finished" };

      case "error":
        return outcome.result.message === undefined ? { kind: "error" } : { kind: "error", message: outcome.result.message };

      case "cancelled":
        return null;
    }
  }

  private async announce(completion: AgentCompletion): Promise<void>
  {
    try {
      await this.announcer.announce(completion);
    } catch (error) {
      console.warn("[nodaw] agent completion announcement failed", error);
    }
  }
}

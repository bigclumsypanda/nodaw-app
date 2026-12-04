import type { NoDawAgentRunResult } from "./NoDawAgentRunResult";

export interface ProjectAgentTurnOutcome
{
  readonly runId: string;
  readonly result: NoDawAgentRunResult;
}

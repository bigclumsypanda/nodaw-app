import type { NoDawGenerationOutcome } from "../Types/NoDawGenerationOutcome";
import type { NoDawAgentStepRecord } from "./NoDawAgentStepRecord";

export interface NoDawAgentRunResult
{
  readonly outcome: NoDawGenerationOutcome;
  readonly finalText: string;
  readonly steps: readonly NoDawAgentStepRecord[];
  readonly committedOperationIds: readonly string[];
  readonly eventsDelivered: number;
  readonly message?: string;
  readonly truncated?: boolean;
}
